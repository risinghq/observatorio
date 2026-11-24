# Series del mapa

La página Mapa pinta denuncias policiales por distrito. Lee archivos estáticos
que arma `pipelines/series`; la app no calcula series ni guarda filas de
denuncias en la base.

## Fuentes

| Archivo             | Fuente                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `sidpol*.json`      | Denuncias policiales de SIDPOL (Ministerio del Interior), un CSV por año en datosabiertos.gob.pe. |
| `population.json`   | Población proyectada al 30 de junio por distrito, INEI (libro xlsx 2018–2026).                    |
| `districts.geojson` | Límites distritales del IGN (geoportal IDEP), simplificados a unos 200 m.                         |

Una denuncia no es un delito comprobado. SIDPOL cuenta denuncias por mes de
registro, no por fecha del hecho. La nota al pie del mapa dice lo mismo.

El IGN guarda sin geometría a 040101 (Arequipa) y 040126 (Yanahuara).
`district_patch.geojson` trae esos dos polígonos de la publicación COD-AB de
OCHA, que usa los mismos límites. Si otro distrito llega vacío, el build se
detiene con su ubigeo.

## Contrato de archivos

Todos los ubigeos tienen seis dígitos.

- `sidpol.json` — índice: `built` (fecha del build), `months` (eje común
  `AAAA-MM`, sin huecos) y `modalities` (`name`, `file`, `total`), de mayor a
  menor total.
- `sidpol-<modalidad>.json` — `{"rows": {ubigeo: [conteo por mes]}}`, alineado a
  `months`. Un distrito sin denuncias en la modalidad no aparece.
- `population.json` — `{"years": [...], "rows": {ubigeo: [habitantes|null]}}`.
  `null` marca un año anterior a la creación del distrito. Sólo trae distritos
  que están en el mapa.
- `districts.geojson` — una feature por distrito con `ubigeo`, `nombre`,
  `provincia` y `departamento`. Los nombres van en tipo título ("San Juan de
  Lurigancho"); el IGN los publica en mayúsculas y sin tildes.

## Cómo lee la web estos archivos

- La tasa es denuncias del periodo por 100 mil habitantes, con la población del
  último año del periodo, o del año anterior más cercano.
- Con menos de 5 denuncias no se muestra tasa: el distrito va en gris.
- Los colores son cinco cortes por cuantiles de los distritos con valor.

## Servirlos

`GET /api/v1/series/:name` entrega un archivo. El nombre debe ser
`[a-z0-9-]+.json` o `.geojson`; cualquier otro responde 404.

- Nube: el bucket R2 `observatorio-series` (binding `SERIES`).
- Base: la carpeta `SERIES_DIR` (por defecto `series`, relativa al directorio de
  trabajo).

Sin archivos, el mapa avisa que los datos todavía no están cargados.

## Reconstruir

```sh
mise run series        # descarga las tres fuentes y escribe app/series/
mise run series:push   # sube app/series/ al bucket R2 (sidpol.json al final)
```

`series:push` sube el índice al final para que la web nunca lea un índice que
apunte a archivos viejos. Para una Base sin red, pasa copias locales:
`uv run python -m pipelines.series OUT --sidpol CARPETA_CSV --population pob.xlsx --districts distritos.geojson`.
