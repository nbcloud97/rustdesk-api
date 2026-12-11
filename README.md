# RustDesk API & Panel de Control

API REST compatible con los clientes oficiales de **RustDesk** y panel de administración web propio, desarrollado en **TypeScript (Fastify + Prisma + PostgreSQL)** y **React (Vite + Tailwind CSS)**, completamente en español y enfocado en la seguridad.

---

## Características principales

### Backend (`api/`)
- **Compatibilidad con clientes oficiales RustDesk (`/api/*`)**:
  - Inicio/cierre de sesión, `heartbeat`, `sysinfo` y consulta de grupos/equipos (`/api/users`, `/api/peers`).
  - Libreta de direcciones legacy (`/api/ab`) y libretas personales/compartidas por GUID (`<gid>-<uid>-<cid>`) con control granular de permisos (`Lectura`, `Lectura/Escritura`, `Control total`) y etiquetas (`/api/ab/*`).
  - Auditoría de conexiones remotas (`/api/audit/conn`) y transferencias de archivos (`/api/audit/file`).
  - WebClient (`/api/server-config`, `/api/server-config-v2`, `/api/shared-peer`).
- **Seguridad reforzada**:
  - Contraseñas cifradas con **Argon2id**.
  - Tokens opacos de sesión (256 bits) almacenados únicamente como **hash SHA-256** en PostgreSQL, con renovación automática y revocación inmediata por dispositivo o cambio de contraseña.
  - Control de fuerza bruta por IP y por cuenta (bloqueo temporal + Captcha SVG de un solo uso).
  - **RBAC estricto** en `/api/admin/*`, protección contra eliminación/degradación del último administrador, validación estricta con **Zod**, `@fastify/helmet`, CORS por lista blanca y registro de acciones administrativas (`admin_audit_logs`).
  - Redacción automática de contraseñas y tokens en los logs (Pino).
- **Integraciones**:
  - **OAuth2 / OIDC** con PKCE (`S256` / `plain`): GitHub, Google, Linux.do y OIDC genérico.
  - **LDAP / Active Directory** con `ldapts`, soporte LDAPS y mapeo de grupos.
  - **Control de `hbbs` / `hbbr`** por socket TCP (`/api/admin/rustdesk/*`), restringido exclusivamente a administradores.
- **Documentación OpenAPI / Swagger** disponible en `/docs`.

### Panel Web (`web/`)
- **100% en español** con diseño limpio, sobrio y adaptable.
- **Modo claro y modo oscuro** con detección automática del sistema y persistencia en `localStorage`.
- **Espacio personal**: Mis equipos, Mi libreta, Colecciones compartidas y reglas, Historial de accesos y Mi cuenta.
- **Administración**: Gestión de usuarios, Inventario global de equipos, Grupos, Auditoría (conexiones, archivos y acciones admin), Proveedores OAuth y Consola `hbbs`/`hbbr`.

---

## Estructura del proyecto

```text
.
├── api/                        # Backend Node.js + TypeScript (Fastify + Prisma)
│   ├── prisma/                 # Esquema PostgreSQL y seed inicial
│   ├── src/                    # Módulos, middlewares, configuración y servidor
│   ├── tests/                  # Pruebas unitarias y de contratos HTTP (Vitest)
│   └── Dockerfile
├── web/                        # Frontend React + Vite + Tailwind CSS
│   ├── src/                    # Vistas personales, administración, layout y temas
│   ├── nginx.conf              # Reverse proxy /api/ y /docs hacia la API
│   └── Dockerfile
├── docker-compose.yml          # Orquestación completa (PostgreSQL + API + Web)
├── ANALISIS_RUSTDESK_API.md    # Estudio técnico del proyecto de referencia
└── DISENO_ARQUITECTURA_API.md  # Documento de diseño y arquitectura
```

---

## Despliegue rápido con Docker

1. Clona el repositorio y levanta los servicios:
   ```bash
   git clone https://github.com/nboleacloud97/rustdesk-api.git
   cd rustdesk-api
   docker compose up -d --build
   ```

2. Consulta la contraseña aleatoria generada para el usuario inicial `admin`:
   ```bash
   docker logs rustdesk-api
   ```

3. Accede a los servicios:
   - **Panel Web**: `http://localhost:8080`
   - **API**: `http://localhost:21114`
   - **Swagger UI**: `http://localhost:8080/docs`

> En producción, cambia `APP_SECRET`, `POSTGRES_PASSWORD` y `CORS_ORIGINS` en `docker-compose.yml` o mediante un archivo `.env`, y sirve el tráfico detrás de un proxy inverso con TLS/HTTPS.

---

## Desarrollo local

### 1. Backend (`api/`)
```bash
cd api
cp .env.example .env
npm install
docker compose up -d postgres
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

Pruebas y verificación:
```bash
npm run typecheck
npm run build
npm test
```

### 2. Panel Web (`web/`)
```bash
cd web
npm install
npm run dev
```

Se abrirá en `http://localhost:5173` con proxy automático hacia `http://localhost:21114`.

---

## Autor

Desarrollado por **[@nboleacloud97](https://github.com/nboleacloud97)**.
