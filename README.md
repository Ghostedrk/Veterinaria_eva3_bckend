# Veterinaria San Francisco

**Aplicación desplegada en AWS EC2:** [https://petcare-sfvet.duckdns.org/](https://petcare-sfvet.duckdns.org/) · Django Admin: [https://petcare-sfvet.duckdns.org/admin/](https://petcare-sfvet.duckdns.org/admin/)

**EC2 backend:** IP elástica `44.213.33.107`. Por seguridad no sirve la interfaz web por IP ni por su DNS de EC2 (HTTP responde 403 y HTTPS rechaza la conexión); solo atiende al dominio, que usan API Gateway y el panel de administración. La interfaz para usuarios es el frontend: [http://100.28.58.152/](http://100.28.58.152/).

Panel interno para el Proyecto 1 de la Evaluación 3 de Desarrollo Backend, cuyo caso académico se llama PetCare. La interfaz lleva el nombre y el logo entregados por el estudiante. El diseño "Huellas" toma el verde y el café del logo, usa un menú lateral y muestra la agenda y la ficha clínica de cada mascota como un camino de huellas. Se adapta a pantallas de celular.

Stack: Django 5.2, Django REST Framework, PostgreSQL, plantillas HTML/CSS, Django Admin, y Gunicorn con Nginx en AWS EC2.

| Requerimiento del caso | Dónde está |
| --- | --- |
| CRUD de tutores y mascotas | Panel (`/gestion/tutores/`, `/gestion/mascotas/`), API (`/api/`) y Admin |
| Agenda con disponibilidad por profesional | `/agenda/`, bloques de disponibilidad y validación de cruces en `clinic/services.py` |
| Ficha clínica (diagnóstico, tratamiento, receta, exámenes) | Atenciones, visibles en el perfil de cada mascota |
| Recordatorios de vacunación y controles | Modelo `Recordatorio` y comando `enviar_recordatorios` (timer de systemd en EC2) |
| Seguridad y sesiones | Login de Django, roles Jefatura y Administración, CSRF, y API restringida a cuentas del personal |

## Evaluación 4: arquitectura AWS, integración y seguridad

El informe técnico con el índice de evidencias está en [`docs/INFORME_EVA4.md`](docs/INFORME_EVA4.md).

| Componente | Dónde |
| --- | --- |
| Frontend separado (JS + JWT) | `frontend/`, instalado con `deploy/frontend-setup.sh` en la EC2 frontend |
| API REST con JWT y OpenAPI | `/api/token/`, `/api/token/refresh/`, `/api/token/logout/`, `/api/yo/`, `/api/salud/`, `/api/{recurso}/` · documentación en `/docs/api/` |
| API Gateway (HTTP API) | Ruta `ANY /api/{proxy+}` con throttling de 2 req/s y ráfaga de 5. La EC2 solo acepta `/api/` con la cabecera que agrega el gateway (`deploy/enable-gateway.sh`) |
| RDS PostgreSQL | Cifrada, privada, con TLS `verify-full` y usuario de aplicación con privilegios mínimos (`deploy/migrate-to-rds.sh`) |
| S3 | Bucket privado con SSE-S3 y versionado; estáticos, adjuntos y reportes con URL prefirmadas (`deploy/enable-s3.sh`) |
| Contraseñas | Argon2id (`PASSWORD_HASHERS`) |
| Rate limit | `deploy/rate-limit-test.ps1` o `deploy/rate-limit-test.sh` |
| DAST | `deploy/zap-scan.sh` (OWASP ZAP Baseline) |
| SAST | SonarQube Cloud (`sonar-project.properties`) |
| Respaldo cada 7 h | `deploy/lambda/rds_snapshot.py` + regla EventBridge `rate(7 hours)` |

## Requisitos

- Python 3.10 o superior y PostgreSQL 14 o superior.
- Django 5.2, Django REST Framework y psycopg se instalan desde `requirements.txt`.

## Ejecutar en Windows

Desde PowerShell, abre la carpeta que contiene `manage.py`:

```powershell
py -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

En PostgreSQL, ejecuta estas sentencias como administrador. Usa una contraseña local propia.

```sql
CREATE ROLE petcare LOGIN PASSWORD 'reemplazar-por-una-clave-local';
CREATE DATABASE petcare OWNER petcare;
```

Configura la conexión y prepara el panel:

```powershell
$env:PGHOST = '127.0.0.1'
$env:PGPORT = '5432'
$env:PGDATABASE = 'petcare'
$env:PGUSER = 'petcare'
$env:PGPASSWORD = 'reemplazar-por-una-clave-local'
& .\.venv\Scripts\python.exe manage.py migrate
& .\.venv\Scripts\python.exe manage.py createsuperuser
& .\.venv\Scripts\python.exe manage.py runserver
```

Abre [el panel local](http://127.0.0.1:8000/) e ingresa con la cuenta creada. El comando `createsuperuser` crea la primera cuenta de **Jefatura**. En **Cuentas**, Jefatura crea las demás cuentas, elige su rol, cambia el rol y activa o desactiva el acceso.

| Rol | Puede | No puede |
| --- | --- | --- |
| **Jefatura** | Todo, incluidas las cuentas del equipo | — |
| **Administración** | Toda la operación, gestión de profesionales, compras con Webpay y Django Admin | Gestionar cuentas |
| **Recepción** | Agenda, citas, disponibilidad, tutores, mascotas, fichas clínicas, recordatorios e inventario | Crear, editar o desactivar profesionales; crear o pagar órdenes de compra; entrar a Django Admin |

Las restricciones de Recepción se aplican en el servidor (panel, API y Django Admin), no solo ocultando botones. El rol se guarda como el grupo "Recepción" de Django, que crea la migración `0003`.

Los **profesionales no se eliminan, se desactivan**, para conservar sus citas y fichas. Un profesional inactivo no aparece al agendar citas, crear disponibilidad ni registrar atenciones. No se puede desactivar a alguien con citas agendadas por delante. Al desactivarlo se libera su disponibilidad futura, y se puede reactivar en cualquier momento.

Para una prueba rápida de la interfaz también puedes usar `$env:PETCARE_DB = 'sqlite'` antes de migrar. Usa PostgreSQL para la evaluación y ejecuta `Remove-Item Env:PETCARE_DB` si activaste SQLite y quieres volver a PostgreSQL.

Si Windows bloquea la extensión binaria de psycopg, puedes usar la variante Python con la biblioteca `libpq` de tu instalación de PostgreSQL. En PowerShell, ajusta la ruta de la versión instalada:

```powershell
$env:PATH = 'C:\Program Files\PostgreSQL\18\bin;' + $env:PATH
$env:PSYCOPG_IMPL = 'python'
```

## Flujos del panel

1. En **Tutores** y **Mascotas**, crea un tutor con correo y vincula la mascota.
2. En **Agenda**, registra un profesional, crea un bloque de disponibilidad y agenda una cita dentro del bloque. El calendario semanal se puede filtrar por profesional. Si dos citas se cruzan para el mismo profesional o mascota, el sistema rechaza el cambio.
3. Desde el perfil de la mascota, registra una atención. La ficha agrupa diagnósticos, tratamientos, recetas y exámenes.
4. Programa un recordatorio de vacunación o control. El sistema calcula cuándo enviarlo a partir de la fecha objetivo y la anticipación. Si indicas una frecuencia en días, cada envío exitoso programa el siguiente.
5. En **Inventario**, crea un insumo y registra entradas y salidas. El historial conserva usuario, fecha y motivo. El inicio muestra insumos con stock igual o inferior al mínimo.
6. En **Compras**, crea una orden de compra con proveedor, insumos, cantidades y precios. Desde la alerta de stock del inicio, **Pedir compra de reposición** la prellena con los insumos bajo el mínimo. Con **Pagar con Webpay** se abre Webpay Plus de Transbank. Si el pago se aprueba, cada insumo entra al inventario como movimiento de entrada. Si se rechaza o se cancela, la orden queda marcada y se puede reintentar o anular.

## Ficha clínica extendida y reportes

- **Servicios y precios** (`/gestion/servicios/`): cada atención registra el servicio y el monto cobrado. Si el monto se deja vacío, se usa el precio del servicio. Los servicios inactivos no se ofrecen en atenciones nuevas.
- **Control de peso**: cada atención puede registrar el peso. El perfil de la mascota muestra la curva de evolución.
- **Archivos adjuntos**: radiografías, ecografías y exámenes (PDF, JPG, PNG o WebP de hasta 10 MB) asociados a la atención. Se valida el contenido real del archivo, se guarda con un nombre aleatorio fuera de la carpeta pública (`PETCARE_MEDIA_ROOT`) y solo lo descarga el personal con sesión.
- **Confirmación de citas sin login**: cada cita agendada tiene un enlace firmado para que el tutor la confirme o cancele. Se envía por correo desde la cita y también automáticamente 24 horas antes (timer de recordatorios). Las citas pueden marcarse como **No asistió**.
- **Consentimientos informados** (`/consentimientos/`): para cirugía, anestesia, eutanasia u otros procedimientos. El tutor lo firma desde su enlace con el dedo o el mouse, en la clínica o a distancia. Al firmar queda bloqueado con el nombre, RUT, fecha, IP y la firma. Se puede imprimir o guardar como PDF.
- **Estadísticas** (`/estadisticas/`, solo Jefatura): ingresos del período y de los últimos 6 meses, ticket promedio, compras, ocupación de agenda por profesional y especialidad, ranking de servicios y tasa de inasistencia.
- **Exportación** (`/reportes/`, Jefatura y Administración): reporte clínico y reporte contable por rango de fechas, en PDF o Excel.

Los enlaces de tutores usan `PETCARE_SITE_URL`, o el dominio de `PETCARE_CSRF_ORIGINS` si existe. Vencen a los 90 días y no permiten acceder a otros datos.

## Pagos con Webpay (simulados)

El pago usa el **ambiente de integración** de Transbank: la página de Webpay es la real, pero con tarjetas de prueba y sin dinero real. Las credenciales públicas de integración vienen configuradas por defecto en `petcare/settings.py`, así que no hay que configurar nada. El servidor necesita salida a Internet hacia `webpay3gint.transbank.cl`.

| Dato de prueba | Valor |
| --- | --- |
| Visa (aprobada) | 4051 8856 0044 6623, CVV 123, cualquier fecha futura |
| Mastercard (rechazada) | 5186 0595 5959 0568, CVV 123 |
| Autenticación del banco | RUT 11.111.111-1, clave 123 |

El flujo está en `clinic/webpay.py` (cliente de la API REST v1.2), `clinic/purchases.py` (reglas del pago) y `clinic/purchase_views.py`. La confirmación se valida en el servidor con Transbank (`commit`): el monto y la orden deben coincidir y cada pago se procesa una sola vez. En Django Admin las órdenes son de solo lectura, para que el pago siempre pase por Webpay.

## Recordatorios

En desarrollo los mensajes se imprimen en la consola. Usa correos ficticios durante las pruebas. En otra terminal con las mismas variables de conexión:

```powershell
& .\.venv\Scripts\python.exe manage.py enviar_recordatorios --cada 60
```

Para una sola ejecución, omite `--cada 60`. Cada ciclo procesa los avisos pendientes y conserva los fallidos para reintento. Un envío de correo y el registro en la base son operaciones separadas. Si el proceso se interrumpe justo después de que SMTP acepta un mensaje, el aviso puede repetirse en el siguiente ciclo.

## API y pruebas

La [API navegable](http://127.0.0.1:8000/api/) reutiliza la sesión del panel. Para escrituras desde un cliente que use esa sesión, envía la cookie de sesión y el token CSRF. Las rutas ofrecen listados paginados y búsqueda mediante `?search=`. Los movimientos admiten lectura y creación para conservar el historial.

```powershell
& .\.venv\Scripts\python.exe manage.py check
& .\.venv\Scripts\python.exe manage.py test
```

Django necesita una base de pruebas temporal. Usa un rol local con permiso `CREATEDB` para ejecutar la suite sobre PostgreSQL, o ejecuta las pruebas con SQLite.

## Django Admin

El panel de Django Admin está en `/admin/` y usa las mismas cuentas del panel clínico. Tiene el nombre y el logo de la veterinaria (`clinic/templates/admin/base_site.html` y `clinic/static/clinic/admin.css`).

- Registra los 9 modelos del dominio con listados, búsquedas, filtros y navegación por fecha.
- Tutores y mascotas muestran en línea sus mascotas, su ficha clínica y sus recordatorios.
- Las citas tienen acciones masivas para marcarlas como atendidas o cancelarlas.
- Los insumos tienen un filtro de stock bajo el mínimo.
- El Admin aplica las mismas reglas que el panel y la API (`clinic/services.py`): rechaza citas fuera de disponibilidad o que se cruzan, rechaza salidas sin stock y deja en solo lectura los recordatorios enviados y los movimientos de inventario.
- **Jefatura** (superusuario) también administra usuarios y grupos. **Administración** gestiona solo los modelos de la clínica.

## Despliegue en AWS EC2

**IP pública (AWS EC2, IP elástica):** `44.213.33.107` · Dominio con HTTPS: [https://petcare-sfvet.duckdns.org/](https://petcare-sfvet.duckdns.org/) · Django Admin: [https://petcare-sfvet.duckdns.org/admin/](https://petcare-sfvet.duckdns.org/admin/)

Arquitectura en una única instancia EC2:

```
Navegador ──HTTP:80──▶ Nginx ──▶ Gunicorn (127.0.0.1:8000) ──▶ Django/DRF ──▶ PostgreSQL (127.0.0.1:5432)
                        └── /static/ (archivos estáticos)      systemd timer ──▶ enviar_recordatorios (cada 15 min)
```

1. En AWS Academy, inicia el Learner Lab y lanza una instancia **Ubuntu Server 24.04**, tipo `t3.small` o `t2.micro`, con el par de llaves `vockey`.
2. En el grupo de seguridad, abre la entrada **SSH (22)** solo para tu IP y **HTTP (80)** para `0.0.0.0/0`. PostgreSQL no se expone.
3. Conéctate por SSH e instala:

   ```bash
   sudo apt-get update && sudo apt-get install -y git
   sudo git clone https://github.com/Ghostedrk/Veterinaria_eva3_bckend.git /opt/petcare
   sudo bash /opt/petcare/deploy/setup.sh
   sudo petcare-manage createsuperuser
   ```

4. Abre `https://petcare-sfvet.duckdns.org/` en el navegador. Con HTTPS activado, la IP de la EC2 ya no sirve la interfaz (403).

`setup.sh` se puede volver a ejecutar sin perder datos. Instala PostgreSQL, Nginx y Python, crea la base y su usuario con una clave aleatoria, y genera `/etc/petcare/petcare.env` con `PETCARE_DEBUG=0` y una `SECRET_KEY` propia. Después aplica las migraciones, ejecuta `collectstatic` y deja los servicios activos al arrancar. La IP y el DNS públicos se agregan solos a `ALLOWED_HOSTS` en cada inicio, porque en AWS Academy la IP cambia al reiniciar el laboratorio.

Operación habitual:

| Acción | Comando |
| --- | --- |
| Actualizar desde GitHub | `sudo bash /opt/petcare/deploy/update.sh` |
| Cargar datos de demostración (solo si la base no tiene tutores) | `sudo petcare-manage datos_demo` |
| Ver registros de la app | `sudo journalctl -u petcare -n 50` |
| Ver recordatorios enviados | `sudo journalctl -u petcare-reminders -n 50` |
| Enviar recordatorios ahora | `sudo petcare-manage enviar_recordatorios` |
| Consola de PostgreSQL | `sudo -u postgres psql petcare` |

### HTTPS (opcional)

Esta instancia ya tiene HTTPS activo en `petcare-sfvet.duckdns.org` con un certificado de Let's Encrypt. Sin dominio, el sitio funciona por HTTP en la IP pública (`PETCARE_HTTPS=0`). Para activar HTTPS con un certificado gratuito de Let's Encrypt:

1. Asocia una IP elástica a la instancia para que la IP no cambie al reiniciar el laboratorio.
2. Crea un subdominio gratuito en [DuckDNS](https://www.duckdns.org) que apunte a esa IP.
3. Abre el puerto **443** en el grupo de seguridad.
4. Ejecuta el script con tu subdominio y tu correo:

   ```bash
   sudo bash /opt/petcare/deploy/enable-https.sh petcare-sf.duckdns.org correo@ejemplo.com
   ```

El script verifica que el dominio apunte a la instancia, obtiene el certificado y activa las cookies seguras y la redirección a HTTPS en Django. Si después alguien entra por `http://IP`, se le redirige al dominio con HTTPS. El certificado se renueva solo y `update.sh` conserva esta configuración.

### Correo de recordatorios

En el servidor los recordatorios se escriben en el registro del sistema. Para enviarlos por correo real hay que configurar las variables `PETCARE_SMTP_*` y quitar `PETCARE_EMAIL_BACKEND`.

