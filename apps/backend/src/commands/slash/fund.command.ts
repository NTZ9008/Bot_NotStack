import { Injectable, Logger } from '@nestjs/common';
import { formatBaht, FUND_LIMITS, roundMoney } from '@notstack/shared';
import { AttachmentBuilder, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { AuditService } from '../../audit/audit.service';
import { ApiException } from '../../common/exceptions/api.exception';
import { SlashCommand } from '../../discord/decorators/slash-command.decorator';
import type { SlashCommandHandler } from '../../discord/interfaces/slash-command.interface';
import { FundService } from '../../fund/fund.service';
import { progressBar } from '../../fund/utils/fund-report';

const STATUS_LABEL = {
    paid: '✅ จ่ายครบแล้ว',
    partial: '🟡 จ่ายบางส่วน',
    unpaid: '❌ ยังไม่จ่าย',
} as const;

@SlashCommand()
@Injectable()
export class FundCommand implements SlashCommandHandler {
    static readonly pluginId = 'savings-goal' as const;
    static readonly data = new SlashCommandBuilder()
        .setName('fund')
        .setDescription('จัดการและตรวจสอบยอดกองทุน / เก็บเงินตามเป้าของเซิร์ฟเวอร์')
        .addSubcommand((sub) => sub.setName('list').setDescription('ดูรายการหัวข้อเก็บเงินทั้งหมดของเซิร์ฟเวอร์'))
        .addSubcommand((sub) =>
            sub
                .setName('status')
                .setDescription('ดูรายละเอียดยอดกองทุนและสถานะการจ่ายของคุณ')
                .addIntegerOption((opt) => opt.setName('topic').setDescription('รหัสหัวข้อ (#ID) — เว้นว่างเพื่อดูหัวข้อล่าสุดที่เปิดอยู่').setMinValue(1))
                .addBooleanOption((opt) => opt.setName('card').setDescription('แนบรูปการ์ดรายงานสรุปกองทุน')),
        )
        .addSubcommand((sub) =>
            sub
                .setName('pay')
                .setDescription('บันทึกการรับเงินให้สมาชิกในหัวข้อ (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('topic').setDescription('รหัสหัวข้อ (#ID)').setMinValue(1).setRequired(true))
                .addUserOption((opt) => opt.setName('member').setDescription('สมาชิกที่ชำระเงิน').setRequired(true))
                .addNumberOption((opt) =>
                    opt.setName('amount').setDescription('จำนวนเงิน (บาท)').setMinValue(0.01).setMaxValue(FUND_LIMITS.amount).setRequired(true),
                )
                .addStringOption((opt) => opt.setName('note').setDescription('หมายเหตุ เช่น โอนผ่านพร้อมเพย์').setMaxLength(200)),
        )
        .addSubcommand((sub) =>
            sub
                .setName('report')
                .setDescription('ส่งการ์ดรายงานสรุปกองทุนเข้าห้องรายงานของเซิร์ฟเวอร์ (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('topic').setDescription('รหัสหัวข้อ (#ID)').setMinValue(1).setRequired(true))
                .addBooleanOption((opt) => opt.setName('mention_unpaid').setDescription('แท็กแจ้งเตือนสมาชิกที่ยังมียอดค้างชำระ')),
        );

    private readonly logger = new Logger('FundCommand');

    constructor(
        private readonly fund: FundService,
        private readonly audit: AuditService,
    ) {}

    async execute(interaction: ChatInputCommandInteraction): Promise<unknown> {
        if (!interaction.inCachedGuild()) {
            return interaction.reply({ content: 'ใช้คำสั่งนี้ได้ในเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
        }

        const sub = interaction.options.getSubcommand();
        const isManager = interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild);
        if ((sub === 'pay' || sub === 'report') && !isManager) {
            return interaction.reply({ content: '🔒 คำสั่งนี้ใช้ได้เฉพาะผู้มีสิทธิ์ Manage Server', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            if (sub === 'list') return await this.handleList(interaction);
            if (sub === 'status') return await this.handleStatus(interaction);
            if (sub === 'pay') return await this.handlePay(interaction);
            if (sub === 'report') return await this.handleReport(interaction);
        } catch (err) {
            if (err instanceof ApiException) {
                return interaction.editReply({ content: `❌ ${err.message}`, allowedMentions: { parse: [] } });
            }
            this.logger.error(`/fund ${sub}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            return interaction.editReply({ content: '❌ ดำเนินการคำสั่งกองทุนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
        }
    }

    private async handleList(interaction: ChatInputCommandInteraction<'cached'>) {
        const topics = await this.fund.list(interaction.guildId);
        if (!topics.length) {
            return interaction.editReply({ content: '📭 เซิร์ฟเวอร์นี้ยังไม่มีหัวข้อกองทุน สามารถสร้างได้ที่หน้า Dashboard' });
        }
        const lines = topics.slice(0, 15).map((topic) => {
            const ratio = topic.target > 0 ? topic.collected / topic.target : topic.memberCount > 0 ? 1 : 0;
            const badge = topic.closed ? '🔒 ปิดแล้ว' : '🟢 เปิดอยู่';
            return `**#${topic.id} ${topic.name}** (${badge})\n\`${progressBar(ratio, 12)}\` · เก็บได้ **${formatBaht(topic.collected)}** / ${formatBaht(topic.target)} (${topic.paidCount}/${topic.memberCount} คน)`;
        });
        const embed = new EmbedBuilder()
            .setColor(0xf59e0b)
            .setTitle(`💰 หัวข้อกองทุนทั้งหมด (${topics.length})`)
            .setDescription(lines.join('\n\n'))
            .setFooter({ text: 'ใช้ /fund status topic:<ID> เพื่อดูรายละเอียดรายบุคคล' });
        return interaction.editReply({ embeds: [embed] });
    }

    private async handleStatus(interaction: ChatInputCommandInteraction<'cached'>) {
        let topicId = interaction.options.getInteger('topic');
        if (!topicId) {
            const topics = await this.fund.list(interaction.guildId);
            const active = topics.find((t) => !t.closed) ?? topics[0];
            if (!active) {
                return interaction.editReply({ content: '📭 เซิร์ฟเวอร์นี้ยังไม่มีหัวข้อกองทุน' });
            }
            topicId = active.id;
        }

        const detail = await this.fund.detail(interaction.guildId, topicId);
        const me = detail.members.find((m) => m.userId === interaction.user.id);
        const ratio = detail.target > 0 ? detail.collected / detail.target : detail.memberCount > 0 ? 1 : 0;
        const remainingTotal = roundMoney(Math.max(0, detail.target - detail.collected));
        const attachCard = interaction.options.getBoolean('card') ?? false;

        const embed = new EmbedBuilder()
            .setColor(detail.closed ? 0x64748b : detail.paidCount === detail.memberCount && detail.memberCount > 0 ? 0x22c55e : 0xf59e0b)
            .setTitle(`💰 #${detail.id} ${detail.name}`)
            .setDescription([detail.description || null, `\`${progressBar(ratio)}\``].filter(Boolean).join('\n'))
            .addFields(
                { name: '🎯 เป้าหมายรวม', value: formatBaht(detail.target), inline: true },
                { name: '💵 เก็บได้แล้ว', value: formatBaht(detail.collected), inline: true },
                { name: '📉 ยอดคงค้างรวม', value: formatBaht(remainingTotal), inline: true },
                { name: '👥 จ่ายครบแล้ว', value: `${detail.paidCount}/${detail.memberCount} คน`, inline: true },
                {
                    name: '🙋 สถานะของคุณ',
                    value: me
                        ? `${STATUS_LABEL[me.status]}\nจ่ายแล้ว **${formatBaht(me.paid)}** / ${formatBaht(me.target)}${me.remaining > 0 ? ` (ค้าง ${formatBaht(me.remaining)})` : ''}`
                        : 'ไม่ได้อยู่ในรายชื่อสมาชิกหัวข้อนี้',
                    inline: false,
                },
            );

        const files: AttachmentBuilder[] = [];
        if (attachCard) {
            const buf = await this.fund.renderReportImage(interaction.guildId, detail.id, true);
            files.push(new AttachmentBuilder(buf, { name: 'fund-report.png' }));
            embed.setImage('attachment://fund-report.png');
        }

        return interaction.editReply({ embeds: [embed], files });
    }

    private async handlePay(interaction: ChatInputCommandInteraction<'cached'>) {
        const topicId = interaction.options.getInteger('topic', true);
        const targetUser = interaction.options.getUser('member', true);
        const amount = roundMoney(interaction.options.getNumber('amount', true));
        const note = interaction.options.getString('note')?.trim() ?? '';

        let detail = await this.fund.detail(interaction.guildId, topicId);
        // เช็คก่อนเพิ่มสมาชิก — addMembers ไม่ห้ามหัวข้อที่ปิดแล้ว
        if (detail.closed) {
            return interaction.editReply({ content: '🔒 หัวข้อนี้ปิดแล้ว บันทึกการรับเงินเพิ่มไม่ได้' });
        }
        let member = detail.members.find((m) => m.userId === targetUser.id);
        if (!member) {
            await this.fund.addMembers(interaction.guildId, topicId, { userIds: [targetUser.id] });
            detail = await this.fund.detail(interaction.guildId, topicId);
            member = detail.members.find((m) => m.userId === targetUser.id);
        }
        if (!member) {
            return interaction.editReply({ content: '❌ ไม่สามารถเพิ่มสมาชิกเข้าหัวข้อกองทุนนี้ได้' });
        }

        await this.fund.addPayment(interaction.guildId, topicId, { memberId: member.id, amount, ...(note ? { note } : {}) }, `@${interaction.user.username}`);
        // คำสั่งจาก Discord ไม่ผ่าน audit middleware ของ HTTP — บันทึกเองให้เทียบกับ Dashboard ได้
        await this.audit.audit(null, {
            action: 'fund.payment_add',
            actor: null,
            guildId: interaction.guildId,
            // targetId = สมาชิก ให้ปุ่ม "Dashboard audit" ใน Inspect ค้นเจอเหมือน audit จาก HTTP
            targetId: targetUser.id,
            metadata: {
                via: 'discord',
                discordUserId: interaction.user.id,
                discordUsername: interaction.user.username,
                topicId,
                amount,
                ...(note ? { note } : {}),
            },
        });
        const updated = await this.fund.detail(interaction.guildId, topicId);
        const refreshedMember = updated.members.find((m) => m.id === member.id);

        return interaction.editReply({
            content: `✅ บันทึกรับเงิน **${formatBaht(amount)}** ของ <@${targetUser.id}> ในหัวข้อ **#${updated.id} ${updated.name}** เรียบร้อยแล้ว${
                refreshedMember ? ` (ยอดรวมที่จ่าย: ${formatBaht(refreshedMember.paid)} / ${formatBaht(refreshedMember.target)})` : ''
            }`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleReport(interaction: ChatInputCommandInteraction<'cached'>) {
        const topicId = interaction.options.getInteger('topic', true);
        const mentionUnpaid = interaction.options.getBoolean('mention_unpaid') ?? false;
        const { channelName } = await this.fund.sendReport(interaction.guildId, topicId, { mentionUnpaid });
        return interaction.editReply({
            content: `📊 ส่งการ์ดรายงานสรุปกองทุน **#${topicId}** เข้าห้อง **#${channelName}** เรียบร้อยแล้ว`,
            allowedMentions: { parse: [] },
        });
    }
}
