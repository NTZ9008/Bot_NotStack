import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import type { AccessRoom, GrantAccessResponse, RoomAccessItem } from '@notstack/shared';
import type { Response } from 'express';
import { Audit } from '../common/decorators/audit.decorator';
import { withServerTiming } from '../common/utils/server-timing';
import { GuildId } from '../guilds/decorators/guild-id.decorator';
import { GuildRoute } from '../guilds/decorators/guild-route.decorator';
import { AccessRoomDto } from './dto/access-room.dto';
import { GrantAccessDto } from './dto/grant-access.dto';
import { RoomAccessService } from './room-access.service';

// ==========================================
// 🎫 ROOM ACCESS API — /api/guilds/:guildId/room-access
// GET  /                  ผู้ที่มีสิทธิ์เข้าห้องพิเศษ
// POST /                  ให้ / ถอนสิทธิ์
// GET  /rooms             ห้องที่ใช้ระบบตั๋ว
// POST /rooms             เพิ่มห้อง, POST /rooms/delete เอาห้องออก
// ==========================================
@GuildRoute()
@Controller('guilds/:guildId/room-access')
export class RoomAccessController {
    constructor(private readonly rooms: RoomAccessService) {}

    @Get()
    list(@GuildId() guildId: string, @Res({ passthrough: true }) res?: Response): Promise<RoomAccessItem[]> {
        return res ? withServerTiming(res, () => this.rooms.list(guildId)) : this.rooms.list(guildId);
    }

    @Audit('room_access.change')
    @Post()
    @HttpCode(HttpStatus.OK)
    change(@GuildId() guildId: string, @Body() body: GrantAccessDto, @Res({ passthrough: true }) res?: Response): Promise<GrantAccessResponse> {
        return res ? withServerTiming(res, () => this.rooms.change(guildId, body)) : this.rooms.change(guildId, body);
    }

    @Get('rooms')
    listRooms(@GuildId() guildId: string, @Res({ passthrough: true }) res?: Response): Promise<AccessRoom[]> {
        return res ? withServerTiming(res, () => this.rooms.rooms(guildId)) : this.rooms.rooms(guildId);
    }

    @Audit('room_access.room_add')
    @Post('rooms')
    @HttpCode(HttpStatus.OK)
    addRoom(@GuildId() guildId: string, @Body() body: AccessRoomDto): Promise<AccessRoom[]> {
        return this.rooms.addRoom(guildId, body.channelId);
    }

    @Audit('room_access.room_remove')
    @Post('rooms/delete')
    @HttpCode(HttpStatus.OK)
    removeRoom(@GuildId() guildId: string, @Body() body: AccessRoomDto): Promise<AccessRoom[]> {
        return this.rooms.removeRoom(guildId, body.channelId);
    }
}
