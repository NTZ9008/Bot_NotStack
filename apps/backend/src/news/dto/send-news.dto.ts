import {
    deleteNewsPostSchema,
    newsListQuerySchema,
    newsSchema,
    newsTemplateSchema,
    saveNewsPostSchema,
    updateNewsPostSchema,
} from '@notstack/shared';
import { createZodDto } from '../../common/dto/create-zod-dto';

export class SendNewsDto extends createZodDto(newsSchema) {}
export class SaveNewsPostDto extends createZodDto(saveNewsPostSchema) {}
export class UpdateNewsPostDto extends createZodDto(updateNewsPostSchema) {}
export class DeleteNewsPostDto extends createZodDto(deleteNewsPostSchema) {}
export class NewsListQueryDto extends createZodDto(newsListQuerySchema) {}
export class SaveNewsTemplateDto extends createZodDto(newsTemplateSchema) {}
