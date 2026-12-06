import { Module } from '@nestjs/common';
import { NewsController } from './news.controller';
import { NewsService } from './news.service';
import { ScheduledNewsTask } from './tasks/scheduled-news.task';

@Module({
    controllers: [NewsController],
    providers: [NewsService, ScheduledNewsTask],
})
export class NewsModule {}
