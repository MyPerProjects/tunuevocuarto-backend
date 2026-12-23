import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  ParseIntPipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { PropertyService } from '../../application/services/property.service';
import { CreatePropertyDto } from '../dtos/create-property.dto';
import { UpdatePropertyDto } from '../dtos/update-property.dto';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('properties')
@ApiBearerAuth('access-token')
@Controller('properties')
@UseGuards(AuthGuard('jwt'))
export class PropertyController {
  constructor(private readonly propertyService: PropertyService) {}

  @ApiOperation({
    summary: 'Registrar una nueva propiedad con pisos y cuartos',
  })
  @Post()
  async create(
    @Body() createPropertyDto: CreatePropertyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.propertyService.createProperty(
      createPropertyDto,
      req.user.userId,
    );
  }

  @ApiOperation({ summary: 'Listar propiedades del dueño autenticado' })
  @Get()
  async findAll(@Req() req: AuthenticatedRequest) {
    return await this.propertyService.findAll(req.user.userId);
  }

  @ApiOperation({ summary: 'Obtener una propiedad por ID' })
  @Get(':id')
  async findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.propertyService.findOne(id, req.user.userId);
  }

  @ApiOperation({
    summary: 'Actualizar datos, pisos y precios de una propiedad',
  })
  @Put(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updatePropertyDto: UpdatePropertyDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.propertyService.updateProperty(
      id,
      updatePropertyDto,
      req.user.userId,
    );
  }

  @ApiOperation({ summary: 'Eliminar una propiedad sin contratos asociados' })
  @Delete(':id')
  async remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return await this.propertyService.removeProperty(id, req.user.userId);
  }
}
