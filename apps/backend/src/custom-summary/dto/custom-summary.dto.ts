import {
    customSummaryCsvRequestSchema,
    customSummaryPdfRequestSchema,
    customSummaryRequestSchema,
    customSummarySendDiscordSchema,
} from '@notstack/shared';
import { createZodDto } from '../../common/dto/create-zod-dto';

export class CustomSummaryRequestDto extends createZodDto(customSummaryRequestSchema) {}
export class CustomSummaryPdfRequestDto extends createZodDto(customSummaryPdfRequestSchema) {}
export class CustomSummaryCsvRequestDto extends createZodDto(customSummaryCsvRequestSchema) {}
export class CustomSummarySendDiscordDto extends createZodDto(customSummarySendDiscordSchema) {}
