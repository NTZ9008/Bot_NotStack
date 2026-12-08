import { activityInspectQuerySchema } from '@notstack/shared';
import { createZodDto } from '../../common/dto/create-zod-dto';

export class ActivityInspectQueryDto extends createZodDto(activityInspectQuerySchema) {}
