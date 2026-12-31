# Lo que cuentan todos (en pruebas desde el 31 dic 2026)

Junta los titulares de distintos medios que hablan de la misma noticia, para una página de PERIÓDICOS ALIAZON.

- `cuentan_todos.py`: el programa. Lee los `noticias-N.json` de medios de España (filas 6-3814 y 4226-4535) de las últimas 24 horas.
- `medios.json`: nombre de cada medio, cuáles son «grandes», cuáles pueden dar el titular principal y cuáles no son un medio de noticias.
- `noticias.json`: el resultado. `noticias`: cuatro medios o más, con alguno grande. `locales`: tres o más y ninguno grande.

Descarta solo: loterías, horóscopos, el tiempo, cabalgatas y San Silvestres; titulares que no comparten los datos propios
de la noticia; notas de prensa copiadas; y fotos que no cargan, son pequeñas, se repiten en varias noticias o por su nombre son de otra cosa.

Se ejecuta con `.github/workflows/cuentan-todos.yml`, cada dos horas. De momento ninguna página lo usa.
