# R294 · Portal de clientes 2027 (/c/{token}) — Sublichat HQ

Se implementó en la misma ruta. Los enlaces que ya recibieron los clientes siguen sirviendo, con el mismo alcance (un servicio o todos los del beneficiario).

## Archivos
| Archivo | Cambio |
|---|---|
| `acceso.html` | Página nueva del portal (diseño aprobado). Incluye noindex, no-referrer y la fuente Inter local. |
| `portal-2027.js` | Lógica del portal: cuentas, acceso por código, guías, reglas, renovar, avisos, promociones, premios y pagos. |
| `portal-2027.css` | Estilos del prototipo, más las piezas reales (selector de cuentas, estados, sorteos, pagos). |
| `assets/portal-2027/` | Logo, Chester, medalla, portada de Netflix, arte de promos, Inter (woff) y su licencia OFL. |
| `api/acceso.js` | La lista sale **sin** correo, clave, PIN ni servidores. `?servicio=código&perfil=n` entrega solo ese servicio y ese perfil, después de revalidar el enlace. |
| `vercel.json` | En `/c/*`: `Cache-Control: no-store`, `X-Robots-Tag: noindex` y `Referrer-Policy: no-referrer`. |
| `tests/` | Prueba nueva `r294-portal-2027`. Se actualizaron 9 pruebas del portal anterior para que revisen los archivos nuevos. |

## Cómo se ven varias cuentas
- **1 cuenta:** la tarjeta sale directa.
- **2 o 3 cuentas:** pestañas.
- **4 o más:** un selector «Cuenta N de X» abre la lista «Mis cuentas». Con más de 8 cuentas, la lista trae buscador.
- Si se repite una plataforma, cada contrato se distingue por perfil y vencimiento.
- Los datos de acceso se cargan por código al tocar «Ver acceso». Así la ficha nunca trae todas las claves de golpe.

## Privacidad
- Al cambiar de servicio o de perfil, al cerrar la hoja o al salir de la pestaña:
  - se ocultan el PIN y la clave;
  - se borran los datos anteriores;
  - se descartan las respuestas que lleguen tarde.
- Nada se guarda en el almacenamiento del teléfono.
- WhatsApp y el calendario (.ics) no llevan el enlace ni las claves.
- Un enlace inválido o revocado muestra un aviso genérico, sin datos del cliente.

## Pruebas
- HQ completo: **843 pasan**. Las 16 que fallan son las mismas de siempre en main (juegos, CAD/Eleven, fechas, alianza); ninguna es del portal.
- Se revisó visualmente a 320, 390 y 1366 px, con datos ficticios armados con el motor real del servidor (`servicioPublico` y `salidaPortal`):
  - una cuenta, TV digital, tres cuentas, nueve cuentas (con una vencida) y la ficha de Publinexthn;
  - «Ver acceso» con cambio de perfil, renovar, promociones, premios y pagos.
- Capturas: carpeta `capturas/` de la entrega.

## Datos que Sublichat todavía no tiene (el portal no los inventa)
- **Equipos registrados y uso simultáneo:** no hay registro. Si se conoce el límite, sale «Su plan permite N dispositivos. El proveedor no informa qué equipos están registrados». El uso simultáneo se omite.
- **Precio de renovación:** no está en la ficha pública. Se muestra la fecha estimada («Si renueva») y el asesor confirma el precio.
- **Zoom de imagen de las promociones:** no se aplica; se usan la imagen y su posición.

## Cómo revertir
Volver a subir las versiones anteriores de `acceso.html` y `api/acceso.js` (están en el historial de GitHub) y quitar el bloque `/c/(.*)` de `vercel.json`. Los archivos nuevos (`portal-2027.*`, `assets/portal-2027/`) pueden quedarse: nadie más los usa.

## Vista de ensayo
Se probó solo en local. Se recomienda abrir en producción el enlace de un cliente de prueba antes de avisar a los clientes.
