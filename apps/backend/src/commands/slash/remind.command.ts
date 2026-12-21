import { Injectable, Logger } from '@nestjs/common';
import { buildDailyCron, REMINDER_LIMITS } from '@notstack/shared';
import { ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { ApiException } from '../../common/exceptions/api.exception';
import { SlashCommand } from '../../discord/decorators/slash-command.decorator';
import type { SlashCommandHandler } from '../../discord/interfaces/slash-command.interface';
import { RemindersService } from '../../reminders/reminders.service';

const SCHEDULE_LABELS = {
    ONCE: 'ครั้งเดียว',
    DAILY: 'รายวัน',
    WEEKLY: 'รายสัปดาห์',
    CRON: 'กำหนดเอง (Cron)',
} as const;

@SlashCommand()
@Injectable()
export class RemindCommand implements SlashCommandHandler {
    static readonly pluginId = 'scheduled-reminders' as const;
    static readonly data = new SlashCommandBuilder()
        .setName('remind')
        .setDescription('จัดการการแจ้งเตือนและนัดหมายตามเวลาของเซิร์ฟเวอร์')
        .addSubcommand((sub) => sub.setName('list').setDescription('ดูรายการแจ้งเตือนที่ตั้งเวลาไว้ทั้งหมด'))
        .addSubcommand((sub) =>
            sub
                .setName('in')
                .setDescription('ตั้งแจ้งเตือนแบบครั้งเดียวในอีก N นาทีข้างหน้า (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('minutes').setDescription('จำนวนนาทีจากตอนนี้ (1–43,200 นาที)').setMinValue(1).setMaxValue(43_200).setRequired(true))
                .addStringOption((opt) => opt.setName('title').setDescription('หัวข้อการแจ้งเตือน').setMaxLength(REMINDER_LIMITS.maxTitleLength).setRequired(true))
                .addStringOption((opt) => opt.setName('message').setDescription('ข้อความที่จะส่ง').setMaxLength(REMINDER_LIMITS.maxMessageLength).setRequired(true))
                .addChannelOption((opt) =>
                    opt
                        .setName('channel')
                        .setDescription('ห้องข้อความที่จะส่ง (เว้นว่าง = ห้องปัจจุบัน)')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
                )
                .addRoleOption((opt) => opt.setName('role').setDescription('ยศที่ต้องการแท็กเมื่อถึงเวลา')),
        )
        .addSubcommand((sub) =>
            sub
                .setName('daily')
                .setDescription('ตั้งแจ้งเตือนรายวันตามเวลาไทย HH:mm (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addStringOption((opt) => opt.setName('time').setDescription('เวลาส่งรายวันตามเวลาไทย เช่น 09:30 หรือ 18:00').setMaxLength(5).setRequired(true))
                .addStringOption((opt) => opt.setName('title').setDescription('หัวข้อการแจ้งเตือน').setMaxLength(REMINDER_LIMITS.maxTitleLength).setRequired(true))
                .addStringOption((opt) => opt.setName('message').setDescription('ข้อความที่จะส่ง').setMaxLength(REMINDER_LIMITS.maxMessageLength).setRequired(true))
                .addChannelOption((opt) =>
                    opt
                        .setName('channel')
                        .setDescription('ห้องข้อความที่จะส่ง (เว้นว่าง = ห้องปัจจุบัน)')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
                )
                .addRoleOption((opt) => opt.setName('role').setDescription('ยศที่ต้องการแท็กเมื่อถึงเวลา')),
        )
        .addSubcommand((sub) =>
            sub
                .setName('toggle')
                .setDescription('เปิดหรือพักรายการแจ้งเตือนตาม #ID (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('id').setDescription('รหัสรายการแจ้งเตือน (#ID)').setMinValue(1).setRequired(true))
                .addBooleanOption((opt) => opt.setName('enabled').setDescription('เปิดใช้งาน (true) หรือพักไว้ (false)').setRequired(true)),
        )
        .addSubcommand((sub) =>
            sub
                .setName('delete')
                .setDescription('ลบรายการแจ้งเตือนตาม #ID (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('id').setDescription('รหัสรายการแจ้งเตือน (#ID)').setMinValue(1).setRequired(true)),
        );

    private readonly logger = new Logger('RemindCommand');

    constructor(private readonly reminders: RemindersService) {}

    async execute(interaction: ChatInputCommandInteraction): Promise<unknown> {
        if (!interaction.inCachedGuild()) {
            return interaction.reply({ content: 'ใช้คำสั่งนี้ได้ในเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
        }

        const sub = interaction.options.getSubcommand();
        const isManager = interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild);
        if (sub !== 'list' && !isManager) {
            return interaction.reply({ content: '🔒 คำสั่งนี้ใช้ได้เฉพาะผู้มีสิทธิ์ Manage Server', flags: MessageFlags.Ephemeral });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            if (sub === 'list') return await this.handleList(interaction);
            if (sub === 'in') return await this.handleIn(interaction);
            if (sub === 'daily') return await this.handleDaily(interaction);
            if (sub === 'toggle') return await this.handleToggle(interaction);
            if (sub === 'delete') return await this.handleDelete(interaction);
        } catch (err) {
            if (err instanceof ApiException) {
                return interaction.editReply({ content: `❌ ${err.message}`, allowedMentions: { parse: [] } });
            }
            this.logger.error(`/remind ${sub}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            return interaction.editReply({ content: '❌ ดำเนินการคำสั่งแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
        }
    }

    private async handleList(interaction: ChatInputCommandInteraction<'cached'>) {
        const { reminders, summary } = await this.reminders.list(interaction.guildId);
        if (!reminders.length) {
            return interaction.editReply({ content: '📭 เซิร์ฟเวอร์นี้ยังไม่มีรายการแจ้งเตือนที่ตั้งเวลาไว้' });
        }

        const lines = reminders.slice(0, 15).map((item) => {
            const state = item.enabled ? '🟢' : '⏸️';
            const next = item.nextRunAt ? `<t:${Math.floor(new Date(item.nextRunAt).getTime() / 1000)}:R>` : 'ไม่มีรอบถัดไป';
            return `${state} **#${item.id} ${item.title}** (${SCHEDULE_LABELS[item.scheduleType]})\nห้อง <#${item.channelId}> · รอบถัดไป: ${next}`;
        });

        const embed = new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle(`⏰ รายการแจ้งเตือน (${summary.enabled}/${summary.total} เปิดใช้งาน)`)
            .setDescription(lines.join('\n\n'))
            .setFooter({ text: `ทั้งหมด ${summary.total}/${REMINDER_LIMITS.maxPerGuild} รายการ · เวลาอ้างอิง Asia/Bangkok` });
        return interaction.editReply({ embeds: [embed] });
    }

    private async handleIn(interaction: ChatInputCommandInteraction<'cached'>) {
        const minutes = interaction.options.getInteger('minutes', true);
        const title = interaction.options.getString('title', true).trim();
        const message = interaction.options.getString('message', true).trim();
        const channelId = interaction.options.getChannel('channel')?.id ?? interaction.channelId;
        const roleId = interaction.options.getRole('role')?.id ?? null;

        const runAt = new Date(Date.now() + minutes * 60_000).toISOString();
        const created = await this.reminders.create(interaction.guildId, {
            title,
            message,
            channelId,
            mentionRoleId: roleId,
            scheduleType: 'ONCE',
            runAt,
            useEmbed: true,
        });

        const unix = created.nextRunAt ? Math.floor(new Date(created.nextRunAt).getTime() / 1000) : Math.floor(new Date(runAt).getTime() / 1000);
        return interaction.editReply({
            content: `⏰ ตั้งแจ้งเตือน **#${created.id} ${created.title}** เรียบร้อยแล้ว จะส่งที่ <#${created.channelId}> เวลา <t:${unix}:F> (<t:${unix}:R>)`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleDaily(interaction: ChatInputCommandInteraction<'cached'>) {
        const time = interaction.options.getString('time', true).trim();
        const cronExpression = buildDailyCron(time);
        if (!cronExpression) {
            return interaction.editReply({ content: '❌ รูปแบบเวลาไม่ถูกต้อง กรุณาระบุเป็น `HH:mm` เช่น `09:30` หรือ `18:00`' });
        }

        const title = interaction.options.getString('title', true).trim();
        const message = interaction.options.getString('message', true).trim();
        const channelId = interaction.options.getChannel('channel')?.id ?? interaction.channelId;
        const roleId = interaction.options.getRole('role')?.id ?? null;

        const created = await this.reminders.create(interaction.guildId, {
            title,
            message,
            channelId,
            mentionRoleId: roleId,
            scheduleType: 'DAILY',
            cronExpression,
            useEmbed: true,
        });

        const nextText = created.nextRunAt ? ` (รอบถัดไป <t:${Math.floor(new Date(created.nextRunAt).getTime() / 1000)}:R>)` : '';
        return interaction.editReply({
            content: `⏰ ตั้งแจ้งเตือนรายวัน **#${created.id} ${created.title}** เวลา **${time} น.** (เวลาไทย) ที่ <#${created.channelId}> เรียบร้อยแล้ว${nextText}`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleToggle(interaction: ChatInputCommandInteraction<'cached'>) {
        const id = interaction.options.getInteger('id', true);
        const enabled = interaction.options.getBoolean('enabled', true);
        const updated = await this.reminders.update(interaction.guildId, id, { enabled });
        return interaction.editReply({
            content: `${updated.enabled ? '🟢 เปิดใช้งาน' : '⏸️ พัก'}รายการแจ้งเตือน **#${updated.id} ${updated.title}** เรียบร้อยแล้ว`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleDelete(interaction: ChatInputCommandInteraction<'cached'>) {
        const id = interaction.options.getInteger('id', true);
        await this.reminders.remove(interaction.guildId, id);
        return interaction.editReply({ content: `🗑️ ลบรายการแจ้งเตือน **#${id}** เรียบร้อยแล้ว` });
    }
}
