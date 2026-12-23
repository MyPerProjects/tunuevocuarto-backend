# CuarTech — Backend API (`tunuevocuarto-backend`)

API REST y servidor WebSocket en tiempo real para **CuarTech (TuNuevoCuarto)**, una plataforma web multipropietario orientada a la gestión de alquileres de habitaciones, mini-departamentos y departamentos en el mercado peruano (Soles `S/`, DNI, celulares `+51`, Yape, BCP y zona horaria `America/Lima`), con automatización de cobranzas y confirmaciones vía **WhatsApp**.

---

## Stack Tecnológico

- **Framework:** NestJS 11 + TypeScript 5
- **Base de datos y ORM:** PostgreSQL (local o Neon) + TypeORM
- **Autenticación y Seguridad:** Passport (Google OAuth 2.0 + JWT), código temporal de intercambio OAuth de un solo uso, `helmet`, `@nestjs/throttler`, `class-validator` (`ValidationPipe` estricto) y CORS restringido
- **Automatización WhatsApp:** `@whiskeysockets/baileys` v7 (conexión directa por WebSocket sin navegador) + `pino`
- **Tiempo real:** Socket.IO (`@nestjs/websockets`) con autenticación JWT y salas privadas por usuario
- **Tareas programadas:** `@nestjs/schedule` (Cron diario en zona horaria `America/Lima`)
- **Documentación y Pruebas:** Swagger (`/api` en desarrollo) y Jest

---

## Funcionalidades Principales

1. **Autenticación segura con Google OAuth 2.0 + JWT**
   - Flujo seguro con código temporal de un solo uso (`?code=...`, TTL 60 s) canjeado vía `POST /auth/exchange` (el JWT nunca viaja en la URL).
   - Soporte opcional de lista blanca de correos (`ALLOWED_EMAILS` en `.env`).
2. **Gestión de Propiedades, Pisos y Unidades**
   - Registro y edición de edificios por pisos y tipos de unidad (`Cuarto`, `Mini-Depa`, `Departamento`) y estados (`vacio`, `ocupado`, `mantenimiento`).
   - Blindaje contra IDOR en pisos/unidades, protección contra modificación u omisión de unidades ocupadas y validación de contratos antes de eliminar.
3. **Padrón de Inquilinos**
   - CRUD aislado por propietario con validación de DNI peruano (8 dígitos), unicidad de DNI por dueño, formato de celular `+51` y protección contra borrado si tiene contratos asociados.
4. **Contratos de Alquiler y Tabla Real de Pagos (`payments`)**
   - Creación, finalización y eliminación de contratos dentro de **transacciones atómicas** (actualizando unidad, contrato y pagos juntos).
   - Prevención de doble contrato activo por inquilino.
   - Registro automático de mensualidades en la tabla `payments` con historial consultable (`GET /leases/:id/payments`) y llave única por `(lease, periodYear, periodMonth)`.
   - Reenvío manual de recordatorio de cobro por WhatsApp (`POST /leases/:id/remind`).
5. **Motor de WhatsApp (Baileys) + Cron Diario de Cobranza**
   - Sesiones aisladas por dueño persistidas en `.baileys_auth/` con **restauración automática al iniciar el servidor** (`OnModuleInit`) y cierre limpio (`OnModuleDestroy`).
   - Emisión en tiempo real de QR y estado de conexión (`LOADING`, `DISCONNECTED`, `CONNECTED`) solo a la sala privada del usuario autenticado (`user_${userId}`).
   - Envío de mensajes de prueba (`POST /whatsapp/test-message`) y reporte del número vinculado.
   - **Cron diario (`03:00 AM America/Lima`):** detecta vencimientos respetando meses cortos (28/29/30 días), evita cobrar en el mes de inicio, registra la deuda en `payments` independientemente del estado de WhatsApp y envía avisos con pausa aleatoria anti-baneo (3–6 s).
6. **Dashboard Operativo y Financiero**
   - KPIs de ocupación, recaudación mensual real, deuda acumulada pendiente, alertas críticas ordenadas por días de atraso (con cálculo exacto `America/Lima` incluso entre cambios de mes), historial real de recaudación mensual y actividad reciente (`CHECK_IN` / `CHECK_OUT`).

---

## Arquitectura del Proyecto

Estructura inspirada en **arquitectura por capas** (`domain`, `application`, `infrastructure`):

```text
src/
├── domain/
│   └── entities/           # Entidades TypeORM: User, Property, Floor, Unit, Tenant, Lease, Payment
├── application/
│   ├── helpers/            # Plantillas de mensajes WhatsApp (cobro y confirmación)
│   └── services/           # Lógica de negocio, cron diario, Baileys y pruebas unitarias (*.spec.ts)
├── infrastructure/
│   ├── auth/               # AuthModule, GoogleStrategy, JwtStrategy, GoogleAuthGuard, tipos req.user
│   ├── controllers/        # Endpoints REST (Auth, Users, Property, Tenant, Lease, Dashboard, Whatsapp)
│   ├── dtos/               # Validación estricta de entrada con class-validator y Swagger
│   ├── gateways/           # WhatsappGateway (Socket.IO /whatsapp autenticado por JWT)
│   ├── modules/            # WhatsappModule
│   └── persistence/        # Repositorios y módulos de persistencia (PropertyModule, UsersModule)
├── app.module.ts           # Configuración global (Config, Schedule, Throttler, TypeORM)
├── app.controller.ts       # Health check (GET /health)
└── main.ts                 # Bootstrap, trust proxy, Helmet, CORS, ValidationPipe y Shutdown Hooks
```

### Modelo de Datos

```text
User (Propietario: Google + Yape + BCP)
 ├── Property (Edificio)
 │     └── Floor (Piso)
 │           └── Unit (Cuarto / Mini-Depa / Departamento)
 └── Tenant (Inquilino: DNI único por dueño, WhatsApp)
       └── Lease (Contrato activo/finalizado vinculando Tenant + Unit)
             └── Payment (Mensualidades reales: periodYear, periodMonth, dueDate, paidAt, status)
```

---

## Endpoints Principales

| Módulo | Método y Ruta | Descripción |
| :--- | :--- | :--- |
| **Salud** | `GET /health` | Verifica disponibilidad del servidor |
| **Auth** | `GET /auth/google` | Inicia flujo Google OAuth 2.0 |
| **Auth** | `GET /auth/google/callback` | Callback de Google; redirige con `?code=` de un solo uso |
| **Auth** | `POST /auth/exchange` | Canjea el código temporal por `access_token` (JWT) |
| **Perfil** | `GET /users/profile` · `PATCH /users/profile` | Consulta y actualiza Yape y cuenta BCP |
| **Propiedades** | `GET/POST /properties` · `GET/PUT/DELETE /properties/:id` | CRUD de edificios, pisos y cuartos |
| **Inquilinos** | `GET/POST /tenants` · `GET/PUT/DELETE /tenants/:id` | CRUD del padrón de inquilinos |
| **Contratos** | `GET/POST /leases` · `DELETE /leases/:id` | Listado con filtros, creación y borrado |
| **Contratos** | `PATCH /leases/:id/payment-status?status=...` | Alterna `al_dia` / `pendiente` y dispara WhatsApp |
| **Contratos** | `POST /leases/:id/remind` | Reenvía recordatorio de pago por WhatsApp |
| **Contratos** | `PATCH /leases/:id/terminate` | Finaliza contrato y libera la habitación |
| **Pagos** | `GET /leases/:id/payments` | Historial mensual de pagos de un contrato |
| **Dashboard** | `GET /dashboard/summary` | KPIs, historial mensual, alertas y actividad reciente |
| **WhatsApp** | `GET /whatsapp/status` · `POST /whatsapp/test-message` · `POST /whatsapp/logout` | Estado, número conectado, prueba y desconexión |
| **WebSocket** | Namespace `/whatsapp` (`qr_code`, `connection_status`) | Eventos en tiempo real autenticados por JWT |

---

## Instalación y Uso en Local

### Requisitos
- **Node.js 20+** (requerido por Baileys v7)
- **PostgreSQL 14+**

### Configuración
1. Instala dependencias:
   ```bash
   npm install
   ```
2. Crea tu archivo `.env` tomando como base `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Completa `DB_*`, `JWT_SECRET`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
3. Inicia en modo desarrollo (en local `DB_SYNCHRONIZE=true` crea las tablas automáticamente):
   ```bash
   npm run start:dev
   ```
   Swagger estará disponible en `http://localhost:3000/api`.

### Scripts de Verificación
```bash
npm run build     # Compila el proyecto en dist/
npm run lint      # Revisa y corrige estilo con ESLint
npm test          # Ejecuta pruebas unitarias con Jest
```

---

## Despliegue en Producción (PM2)

El archivo `ecosystem.config.js` está preparado para producción en Linux (ej. Oracle Cloud VM) con:
- `instances: 1` y `exec_mode: 'fork'` (requerido porque las sesiones de Baileys, sockets y el cron corren en memoria del proceso).
- `TZ: 'America/Lima'`, `NODE_ENV: 'production'`, `cwd: __dirname`, `kill_timeout: 10000` y `exp_backoff_restart_delay: 200`.

```bash
npm ci
npm run build
pm2 start ecosystem.config.js
pm2 save
```

> **Nota sobre base de datos en producción:** `synchronize` se desactiva automáticamente cuando `NODE_ENV=production` para proteger los datos. Si agregas una nueva entidad/tabla, habilita temporalmente `DB_SYNCHRONIZE=true` en el primer arranque o aplica una migración SQL y vuelve a dejarlo en `false`.
