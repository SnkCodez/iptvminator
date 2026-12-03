# Registro de cambios de IPTVminator

Una sección por versión, la más nueva arriba, con la fecha en que se unió a
`master`. Se escribe a partir de las notas de `.changes/` y se actualiza cada vez
que una versión se une con `master`.

## 0.2.0 — 2026-12-02

**Pantalla completa en el TV.**

- En Android TV, OK sobre un canal, una película o un episodio lo abre en
  pantalla completa al instante, en negro con un círculo de carga hasta que la
  imagen se mueve.
- Si el video se traba, el círculo vuelve a aparecer después de 1 segundo; si
  no arranca en 15 segundos o da error, se muestra un mensaje en pantalla
  completa y Atrás vuelve.
- Atrás en un canal en vivo lo detiene de verdad y cierra la conexión con el
  proveedor (hay proveedores que permiten una sola); en una película o un
  episodio, lo cierra y vuelve a su botón Play.
- Los controles aparecen con OK o con cualquier flecha. En la línea de tiempo,
  un toque solo explica; con doble toque se elige el punto, OK salta y Atrás
  cancela.
- Si el TV no deja usar la pantalla completa, el reproductor igual cubre toda
  la pantalla.
- Los archivos que se descargan ya no llevan la versión en el nombre:
  `iptvminator.apk`, `iptvminator-windows-x64-setup.exe`,
  `iptvminator-mac-arm64.dmg` / `.zip` y `iptvminator-mac-x64.dmg` / `.zip`.

## 0.1.0 — 2026-12-02

**Primera versión de IPTVminator: nombre propio y navegación con el control
remoto en el TV.**

- Nombre, logo, datos y actualizaciones propios de IPTVminator, en la PC y en
  la app de Android TV (con su propia identidad de app).
- El instalador de Windows ya no se instala encima de la app original.
- Zonas del control remoto en Android TV: la barra izquierda baja ícono por
  ícono hasta Ajustes, Derecha entra al contenido e Izquierda vuelve a la
  sección actual.
- En las listas largas las flechas recorren cada fila y cada categoría, y solo
  salen del contenido desde su primera fila; Derecha al final de una fila ya no
  salta a la barra de pestañas.
- OK sobre una película, una serie o un resultado de búsqueda deja el foco en
  Play / Continuar en cuanto aparecen los detalles, también en un TV lento.
  Atrás vuelve a lo que se abrió y, si hay un episodio reproduciéndose, primero
  lo cierra.
- El APK de Android TV se publica como borrador en GitHub con el nombre de su
  versión.
