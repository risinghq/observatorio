# Revisión

Guía para analistas: la página Revisión convierte las propuestas del modelo en
grafo confirmado. Las escrituras piden el rol de analista; las fusiones, el de
supervisor. Cada acción queda registrada en el registro de revisión con tu
correo.

Cada cola es una tabla: marca filas para actuar en lote, o marca una sola para
abrir su panel de detalle. Si una fila falla en un lote, el resto sigue y el
error se lista al final.

## Menciones

Una mención es un nombre que el modelo encontró en un documento y aún no sabe a
qué nodo pertenece. Tres salidas:

- **Vincular**: elige un candidato de la lista (ordenada por alias exacto y
  luego por parecido de nombre), o busca el nodo por nombre o alias.
- **Crear nodo**: la mención se vuelve un nodo nuevo y su texto queda como
  alias. Elige el tipo y, si hace falta, edita el nombre.
- **Descartar**: la mención se retira y sus afirmaciones pendientes se rechazan.

## Afirmaciones

Una afirmación relaciona dos menciones («X opera en Y»). Sólo se confirma cuando
las dos menciones ya están vinculadas a un nodo; si falta alguna, la fila lo
indica y la confirmación falla con el motivo.

Al confirmar, la arista se crea o se reutiliza y la afirmación queda como
evidencia con su documento, confianza y parafraseo. Si el tipo de vínculo admite
periodo (dirigir, integrar, operar, atender), el detalle muestra «Válido desde»
y «Válido hasta». Rechazar retira la afirmación.

## Fusiones

La cola lista pares de nodos que comparten nombre o alias — posibles duplicados.
Al fusionar eliges cuál sobrevive: sus aristas, alias y atributos del otro se
mueven a él. La fusión no se puede deshacer, y sólo un supervisor la ejecuta.

## Documentos

La cola lista documentos con sus conteos de menciones y afirmaciones. Filtra por
título o por «con propuestas pendientes».

- **Borrar** elimina el documento con sus menciones y afirmaciones; las aristas
  confirmadas se quedan. Si el documento sostiene evidencia confirmada, lo borra
  un supervisor. La referencia borrada queda registrada y la cosecha no la
  vuelve a agregar.
- **Subir CSV cerrado** carga un CSV con `titulo`, `texto` (obligatorios),
  `fecha` y `fuente`. El documento queda restringido: ningún modelo alojado lo
  recibe. Subir el mismo texto dos veces no duplica nada.
