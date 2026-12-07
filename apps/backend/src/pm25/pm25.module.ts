import { Module } from '@nestjs/common';
import { Air4ThaiClient } from './clients/air4thai.client';
import { OpenMeteoAirClient } from './clients/openmeteo-air.client';
import { Pm25InteractionListener } from './listeners/pm25-interaction.listener';
import { Pm25Controller } from './pm25.controller';
import { Pm25Service } from './pm25.service';
import { Pm25MonitorTask } from './tasks/pm25-monitor.task';

@Module({
    controllers: [Pm25Controller],
    providers: [Air4ThaiClient, OpenMeteoAirClient, Pm25Service, Pm25MonitorTask, Pm25InteractionListener],
    exports: [Pm25Service, Air4ThaiClient, OpenMeteoAirClient],
})
export class Pm25Module {}
