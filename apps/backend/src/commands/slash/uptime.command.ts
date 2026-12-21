import { Injectable, Logger } from '@nestjs/common';
import { UPTIME_LIMITS, type UptimeIntervalMinutes, type UptimeStatus } from '@notstack/shared';
import { ChannelType, EmbedBuilder, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { ApiException } from '../../common/exceptions/api.exception';
import { SlashCommand } from '../../discord/decorators/slash-command.decorator';
import type { SlashCommandHandler } from '../../discord/interfaces/slash-command.interface';
import { UptimeService } from '../../uptime/uptime.service';

const CHECK_COOLDOWN_MS = 15_000;

const STATUS_BADGE: Record<UptimeStatus, string> = {
    UP: '🟢 UP',
    DOWN: '🔴 DOWN',
    UNKNOWN: '⚪ รอตรวจ',
};

@SlashCommand()
@Injectable()
export class UptimeCommand implements SlashCommandHandler {
    static readonly pluginId = 'uptime-monitor' as const;
    static readonly data = new SlashCommandBuilder()
        .setName('uptime')
        .setDescription('ตรวจสอบสถานะเว็บไซต์และ API ที่เซิร์ฟเวอร์เฝ้าระวัง')
        .addSubcommand((sub) => sub.setName('status').setDescription('ดูภาพรวมสถานะ Uptime 24 ชม. และ Latency ของทุกรายการ'))
        .addSubcommand((sub) =>
            sub
                .setName('check')
                .setDescription('สั่งยิงตรวจสอบเป้าหมาย #ID ทันที (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('id').setDescription('รหัสเป้าหมาย (#ID)').setMinValue(1).setRequired(true)),
        )
        .addSubcommand((sub) =>
            sub
                .setName('add')
                .setDescription('เพิ่มเว็บไซต์หรือ API เข้าสู่ระบบตรวจสอบอัตโนมัติ (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addStringOption((opt) =>
                    opt.setName('name').setDescription('ชื่อบริการ เช่น Main API').setMaxLength(UPTIME_LIMITS.maxNameLength).setRequired(true),
                )
                .addStringOption((opt) =>
                    opt.setName('url').setDescription('URL (http:// หรือ https://)').setMaxLength(UPTIME_LIMITS.maxUrlLength).setRequired(true),
                )
                .addIntegerOption((opt) =>
                    opt
                        .setName('interval')
                        .setDescription('ความถี่ในการตรวจ (ค่าเริ่มต้น 5 นาที)')
                        .addChoices({ name: 'ทุก 1 นาที', value: 1 }, { name: 'ทุก 5 นาที', value: 5 }, { name: 'ทุก 15 นาที', value: 15 }),
                )
                .addChannelOption((opt) =>
                    opt
                        .setName('channel')
                        .setDescription('ห้องแจ้งเตือนเมื่อสถานะเปลี่ยน (เว้นว่าง = ห้องปัจจุบัน)')
                        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
                )
                .addRoleOption((opt) => opt.setName('role').setDescription('ยศที่ต้องการแท็กเมื่อระบบล่ม')),
        )
        .addSubcommand((sub) =>
            sub
                .setName('remove')
                .setDescription('ลบเป้าหมาย #ID ออกจากการตรวจสอบ (เฉพาะผู้ดูแลเซิร์ฟเวอร์)')
                .addIntegerOption((opt) => opt.setName('id').setDescription('รหัสเป้าหมาย (#ID)').setMinValue(1).setRequired(true)),
        );

    private readonly logger = new Logger('UptimeCommand');
    private readonly lastCheckByUser = new Map<string, number>();

    constructor(private readonly uptime: UptimeService) {}

    async execute(interaction: ChatInputCommandInteraction): Promise<unknown> {
        if (!interaction.inCachedGuild()) {
            return interaction.reply({ content: 'ใช้คำสั่งนี้ได้ในเซิร์ฟเวอร์เท่านั้น', flags: MessageFlags.Ephemeral });
        }

        const sub = interaction.options.getSubcommand();
        const isManager = interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild);
        if (sub !== 'status' && !isManager) {
            return interaction.reply({ content: '🔒 คำสั่งนี้ใช้ได้เฉพาะผู้มีสิทธิ์ Manage Server', flags: MessageFlags.Ephemeral });
        }

        if (sub === 'check') {
            const now = Date.now();
            const readyAt = (this.lastCheckByUser.get(interaction.user.id) ?? 0) + CHECK_COOLDOWN_MS;
            if (now < readyAt) {
                return interaction.reply({
                    content: `⏳ ใช้ /uptime check ได้อีกครั้ง <t:${Math.ceil(readyAt / 1000)}:R>`,
                    flags: MessageFlags.Ephemeral,
                });
            }
            this.lastCheckByUser.set(interaction.user.id, now);
            if (this.lastCheckByUser.size > 1000) {
                for (const [uid, at] of this.lastCheckByUser) if (now - at >= CHECK_COOLDOWN_MS) this.lastCheckByUser.delete(uid);
            }
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        try {
            if (sub === 'status') return await this.handleStatus(interaction, isManager);
            if (sub === 'check') return await this.handleCheck(interaction);
            if (sub === 'add') return await this.handleAdd(interaction);
            if (sub === 'remove') return await this.handleRemove(interaction);
        } catch (err) {
            if (err instanceof ApiException) {
                return interaction.editReply({ content: `❌ ${err.message}`, allowedMentions: { parse: [] } });
            }
            this.logger.error(`/uptime ${sub}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            return interaction.editReply({ content: '❌ ดำเนินการคำสั่ง Uptime Monitor ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
        }
    }

    private async handleStatus(interaction: ChatInputCommandInteraction<'cached'>, showUrl: boolean) {
        const { targets, summary } = await this.uptime.list(interaction.guildId);
        if (!targets.length) {
            return interaction.editReply({ content: '📭 เซิร์ฟเวอร์นี้ยังไม่ได้ตั้งเป้าหมาย Uptime Monitor' });
        }

        const lines = targets.slice(0, 15).map((t) => {
            const badge = t.enabled ? STATUS_BADGE[t.lastStatus] : '⏸️ พักการตรวจ';
            const uptimePct = t.uptime24hPercent !== null ? `${t.uptime24hPercent.toFixed(2)}%` : '-';
            const latency = t.lastLatencyMs !== null ? `${t.lastLatencyMs} ms` : '-';
            const code = t.lastStatusCode !== null ? `HTTP ${t.lastStatusCode}` : '';
            return `**#${t.id} ${t.name}** — ${badge}${code ? ` (${code})` : ''}\n${showUrl ? `\`${t.url}\` · ` : ''}Uptime 24h: **${uptimePct}** · Latency: **${latency}** · ทุก ${t.intervalMinutes} นาที`;
        });

        const overallPct = summary.overallUptime24hPercent !== null ? `${summary.overallUptime24hPercent.toFixed(2)}%` : '-';
        const color = summary.downCount > 0 ? 0xe03131 : summary.upCount > 0 ? 0x2f9e44 : 0x64748b;

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`💓 สถานะระบบ Uptime Monitor (${summary.upCount} UP / ${summary.downCount} DOWN)`)
            .setDescription(lines.join('\n\n'))
            .setFooter({
                text: `Uptime เฉลี่ย 24 ชม.: ${overallPct} · ทั้งหมด ${summary.totalTargets}/${UPTIME_LIMITS.maxTargetsPerGuild} รายการ`,
            });
        return interaction.editReply({ embeds: [embed] });
    }

    private async handleCheck(interaction: ChatInputCommandInteraction<'cached'>) {
        const id = interaction.options.getInteger('id', true);
        const result = await this.uptime.checkNow(interaction.guildId, id);
        const code = result.lastStatusCode !== null ? ` · HTTP ${result.lastStatusCode}` : '';
        const latency = result.lastLatencyMs !== null ? ` · ${result.lastLatencyMs} ms` : '';
        return interaction.editReply({
            content: `${STATUS_BADGE[result.lastStatus]} **#${result.id} ${result.name}** (\`${result.url}\`)${code}${latency}`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleAdd(interaction: ChatInputCommandInteraction<'cached'>) {
        const name = interaction.options.getString('name', true).trim();
        const url = interaction.options.getString('url', true).trim();
        const intervalRaw = interaction.options.getInteger('interval') ?? 5;
        const intervalMinutes: UptimeIntervalMinutes = intervalRaw === 1 || intervalRaw === 15 ? intervalRaw : 5;
        const channelId = interaction.options.getChannel('channel')?.id ?? interaction.channelId;
        const mentionRoleId = interaction.options.getRole('role')?.id ?? null;

        const created = await this.uptime.create(interaction.guildId, {
            name,
            url,
            intervalMinutes,
            channelId,
            mentionRoleId,
            enabled: true,
        });

        return interaction.editReply({
            content: `✅ เพิ่มการตรวจสอบ **#${created.id} ${created.name}** (\`${created.url}\`) ทุก **${created.intervalMinutes} นาที** แจ้งเตือนที่ <#${created.channelId}> เรียบร้อยแล้ว`,
            allowedMentions: { parse: [] },
        });
    }

    private async handleRemove(interaction: ChatInputCommandInteraction<'cached'>) {
        const id = interaction.options.getInteger('id', true);
        await this.uptime.remove(interaction.guildId, id);
        return interaction.editReply({ content: `🗑️ ลบเป้าหมาย Uptime Monitor **#${id}** เรียบร้อยแล้ว` });
    }
}
