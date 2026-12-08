import { Injectable, Logger, Optional } from '@nestjs/common';
import { PLUGIN_BOT_DISABLED_MESSAGE } from '@notstack/shared';
import { MessageFlags, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { SlashCommand } from '../../discord/decorators/slash-command.decorator';
import type { SlashCommandHandler } from '../../discord/interfaces/slash-command.interface';
import { PluginsService } from '../../plugins/plugins.service';
import { Pm25Service } from '../../pm25/pm25.service';

const COOLDOWN_MS = 15 * 1000;

@SlashCommand()
@Injectable()
export class Pm25Command implements SlashCommandHandler {
    static readonly data = new SlashCommandBuilder()
        .setName('pm25')
        .setDescription('ดูค่าฝุ่น PM2.5 จากสถานีจริง Air4Thai พร้อมกราฟพยากรณ์ 24 ชม. และตั้งแจ้งเตือน DM')
        .addStringOption((option) =>
            option.setName('location').setDescription('ชื่อเขต/จังหวัด หรือชื่อสถานี Air4Thai (เว้นว่าง = พื้นที่หลักของเซิร์ฟเวอร์)').setMaxLength(100),
        );

    private readonly logger = new Logger('PM25');
    private readonly lastUsed = new Map<string, number>();

    constructor(
        private readonly pm25: Pm25Service,
        @Optional() private readonly plugins?: PluginsService,
    ) {}

    async execute(interaction: ChatInputCommandInteraction) {
        if (interaction.guildId && this.plugins && !(await this.plugins.isInstalled(interaction.guildId, 'pm25-monitor'))) {
            return interaction.reply({ content: PLUGIN_BOT_DISABLED_MESSAGE, flags: MessageFlags.Ephemeral });
        }

        const now = Date.now();
        const readyAt = (this.lastUsed.get(interaction.user.id) ?? 0) + COOLDOWN_MS;
        if (now < readyAt) {
            return interaction.reply({ content: `⏳ ใช้ /pm25 ได้อีกครั้ง <t:${Math.ceil(readyAt / 1000)}:R>`, flags: MessageFlags.Ephemeral });
        }
        this.lastUsed.set(interaction.user.id, now);
        if (this.lastUsed.size > 1000) {
            for (const [id, at] of this.lastUsed) if (now - at >= COOLDOWN_MS) this.lastUsed.delete(id);
        }

        const location = interaction.options.getString('location')?.trim() || null;
        await interaction.deferReply();
        try {
            const report = await this.pm25.buildCommandReport(interaction.guildId, location, interaction.user.id);
            if (!report) {
                return interaction.editReply({
                    content: location ? `❌ ไม่พบพื้นที่หรือสถานีตรวจวัดสำหรับ **${location}**` : '❌ ไม่สามารถดึงข้อมูลฝุ่น PM2.5 ได้ในขณะนี้',
                    allowedMentions: { parse: [] },
                });
            }
            await interaction.editReply({
                embeds: report.embeds,
                files: report.files,
                components: report.components,
            });
        } catch (err) {
            this.logger.error(`/pm25 ${location ?? ''}: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
            await interaction
                .editReply({ content: '❌ ดึงข้อมูลฝุ่น PM2.5 ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', embeds: [], files: [], components: [] })
                .catch(() => {});
        }
    }
}
