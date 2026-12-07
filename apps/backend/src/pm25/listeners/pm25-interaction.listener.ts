import { Injectable, Logger, Optional } from '@nestjs/common';
import { PLUGIN_BOT_DISABLED_MESSAGE, roundPm25 } from '@notstack/shared';
import { Events, MessageFlags, type Interaction } from 'discord.js';
import { OnDiscord } from '../../discord/decorators/on-discord.decorator';
import { PluginsService } from '../../plugins/plugins.service';
import { parsePm25SubCustomId, Pm25Service } from '../pm25.service';

@Injectable()
export class Pm25InteractionListener {
    private readonly logger = new Logger('PM25');

    constructor(
        private readonly pm25: Pm25Service,
        @Optional() private readonly plugins?: PluginsService,
    ) {}

    @OnDiscord(Events.InteractionCreate)
    async onInteraction(interaction: Interaction): Promise<void> {
        if (!interaction.isButton()) return;
        const parsed = parsePm25SubCustomId(interaction.customId);
        if (!parsed) return;

        if (!interaction.guildId) {
            await interaction.reply({ content: '❌ ใช้ได้เฉพาะในเซิร์ฟเวอร์', flags: MessageFlags.Ephemeral }).catch(() => {});
            return;
        }

        if (this.plugins && !(await this.plugins.isInstalled(interaction.guildId, 'pm25-monitor'))) {
            await interaction.reply({ content: PLUGIN_BOT_DISABLED_MESSAGE, flags: MessageFlags.Ephemeral }).catch(() => {});
            return;
        }

        // ดึงชื่อสถานที่จากหัว Embed เดิม
        const rawTitle = interaction.message.embeds[0]?.title ?? '';
        const locationName = rawTitle.includes('·') ? rawTitle.split('·').slice(1).join('·').trim() : `${parsed.lat}, ${parsed.lon}`;

        try {
            const result = await this.pm25.toggleUserSubscription({
                guildId: interaction.guildId,
                userId: interaction.user.id,
                locationName: locationName || `${parsed.lat}, ${parsed.lon}`,
                stationId: parsed.stationId,
                lat: parsed.lat,
                lon: parsed.lon,
                threshold: parsed.threshold,
            });

            const msg = result.subscribed
                ? `🔔 เปิดแจ้งเตือนฝุ่น PM2.5 ทาง DM สำหรับ **${result.locationName}** แล้ว (แจ้งเตือนเมื่อ ≥ ${roundPm25(result.threshold)} µg/m³)`
                : `🔕 ยกเลิกการแจ้งเตือนฝุ่น PM2.5 ทาง DM สำหรับ **${result.locationName}** เรียบร้อยแล้ว`;

            await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral });
        } catch (err) {
            this.logger.warn(`toggle PM2.5 DM subscription failed: ${err instanceof Error ? err.message : String(err)}`);
            const message = err instanceof Error ? err.message : 'ไม่สามารถตั้งค่าแจ้งเตือนได้ในขณะนี้';
            await interaction.reply({ content: `❌ ${message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
        }
    }
}
