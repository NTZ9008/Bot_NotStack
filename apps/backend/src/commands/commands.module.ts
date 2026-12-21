import { Module } from '@nestjs/common';
import { FundModule } from '../fund/fund.module';
import { GrafanaModule } from '../grafana/grafana.module';
import { LevelsModule } from '../levels/levels.module';
import { Pm25Module } from '../pm25/pm25.module';
import { RankModule } from '../rank/rank.module';
import { RemindersModule } from '../reminders/reminders.module';
import { UptimeModule } from '../uptime/uptime.module';
import { WeatherModule } from '../weather/weather.module';
import { WelcomeModule } from '../welcome/welcome.module';
import { COMMANDS } from './commands.constants';
import { InteractionListener } from './listeners/interaction.listener';

@Module({
    imports: [LevelsModule, Pm25Module, RankModule, WelcomeModule, WeatherModule, GrafanaModule, FundModule, RemindersModule, UptimeModule],
    providers: [...COMMANDS, InteractionListener],
})
export class CommandsModule {}
