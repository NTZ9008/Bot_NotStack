import { pm25MonitorInputSchema, updatePm25MonitorSchema } from '@notstack/shared';
import { createZodDto } from '../../common/dto/create-zod-dto';

export class CreatePm25MonitorDto extends createZodDto(pm25MonitorInputSchema) {}
export class UpdatePm25MonitorDto extends createZodDto(updatePm25MonitorSchema) {}
