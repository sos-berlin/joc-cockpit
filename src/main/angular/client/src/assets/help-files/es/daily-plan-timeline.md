# Línea de Tiempo del Plan Diario

Se pueden aplicar dependencias a los Workflows mediante [Tableros de Avisos](/resources-notice-boards), que hacen que un Workflow dependiente espere a que otro Workflow o el usuario publique un Aviso.

Las dependencias entre Workflows pueden hacerse cumplir para todos los días y para fechas específicas del Plan Diario, por ejemplo:

- El Workflow 1 se ejecuta de lunes a viernes.
- El Workflow 2 se ejecuta de lunes a domingo y depende de la ejecución previa del Workflow 1.
- Durante los fines de semana el Workflow 1 no se iniciará. Para permitir que el Workflow 2 se inicie los fines de semana, la dependencia se asigna al Plan Diario mediante *Tableros de Avisos Planificables*: si no se anuncia ninguna Orden para el Workflow 1, la dependencia se ignorará.

La sub-vista **Línea de Tiempo** muestra las Rutas Críticas, que incluyen varios Workflows encadenados por dependencias. Las Rutas Críticas se evalúan en cuanto a su finalización a tiempo y ofrecen operaciones para modificar las horas de inicio de las Órdenes en consecuencia.

Los usuarios interesados en identificar los motivos por los que los Workflows están esperando pueden usar la sub-vista [Plan Diario - Dependencias](/daily-plan-dependencies).

## Calendario

El widget de calendario permite seleccionar una fecha del Plan Diario para la que se mostrarán las Rutas Críticas.

- **Color Rojo Claro**: fechas de plan pasadas que están cerradas y que no permiten agregar Órdenes.
- **Color Verde**: fechas de plan pasadas y futuras que están abiertas y que permiten agregar Órdenes.

Las operaciones sobre fechas de plan incluyen:

- **Abrir Plan**: esto ocurre automáticamente si se agregan nuevas Órdenes para una fecha de plan. Los usuarios pueden reabrir un plan cerrado.
- **Cerrar Plan**: un plan abierto se cierra y no permite agregar Órdenes. Esto ocurre automáticamente para fechas de plan pasadas con un retraso de un día. Los usuarios pueden ajustar la configuración correspondiente desde la página [Configuración - Plan Diario](/settings-daily-plan). Los usuarios pueden cerrar un plan abierto antes para evitar que se agreguen más Órdenes.

## Visualización de la Línea de Tiempo

La sub-vista muestra las Rutas Críticas de Workflows encadenados por dependencias, indicando uno de los siguientes estados:

- **Intervención**: indica que la Ruta Crítica requiere la intervención del usuario para completarse. Los posibles motivos incluyen que
  - faltan Órdenes para Workflows que publican Avisos.
  - hay Órdenes en un estado que les impide avanzar, por ejemplo Órdenes *fallidas*, *suspendidas* o *a confirmar*.
- **Rutina**: indica que la Ruta Crítica aún no se ha completado; sin embargo, los Avisos requeridos están disponibles o hay Órdenes disponibles que publicarán los Avisos correspondientes más tarde.
- **Éxito**: indica que la Ruta Crítica se completó correctamente con todas las dependencias resueltas.

Se muestran los siguientes objetos:

- **Workflow Emisor**: en el lado izquierdo se muestra el Workflow que publica Avisos.
- **Aviso**: en la sección central se muestra el nombre del Tablero de Avisos que crea el Aviso.
- **Workflow Receptor**: en el lado derecho se muestra el Workflow que espera o consume el Aviso.

Se indican las siguientes relaciones:

- **Workflow Emisor**: crea uno o más Avisos que son esperados/consumidos por uno o más *Workflows Receptores*.
- **Workflow Receptor**: espera/consume uno o más Avisos de los mismos o de distintos *Workflows Emisores*.

El estado de cumplimiento de las dependencias se indica mediante líneas:

- **Línea de Color Azul**: se anuncia un Aviso para un momento futuro en el que la Orden del *Workflow Emisor* se iniciará y creará el Aviso.
- **Línea de Color Verdoso**: la dependencia no está resuelta; se ha publicado un Aviso, pero aún no ha sido procesado por todos los *Workflows Receptores*.
  - **Workflow Receptor de Color Verdoso**: la Orden del *Workflow Receptor* se ha iniciado, pero no ha avanzado hasta la instrucción del Workflow que verifica los Avisos.
  - **Workflow Receptor de Color Azul**: la Orden del *Workflow Receptor* está planificada para iniciarse en un momento posterior durante el día.
- **Línea de Color Gris**: la dependencia está resuelta; el Aviso se ha publicado y ha sido consumido por un *Workflow Receptor*.

## Filtros

### Filtro: Ruta Crítica

La visualización de las Rutas Críticas puede limitarse con los siguientes filtros:

- **Faltante**: Rutas Críticas que incluyen Workflows para los que faltan Órdenes.
- **Completado**: Rutas Críticas que se completaron correctamente.
- **Planificado**: Rutas Críticas que incluyen Órdenes *planificadas* con una hora de inicio posterior durante el día.
- **\<*estado-de-orden*\>**: Rutas Críticas que contienen Órdenes de los *estados-de-orden* indicados.

### Filtro: Aviso

Los filtros permiten limitar la visualización de las Rutas Críticas según los Avisos:

- **Avisos Anunciados**: muestra las Rutas Críticas de los Workflows para los que hay Avisos anunciados, es decir, Órdenes planificadas que aún no se han iniciado y que aún no han publicado el Aviso. Cuando se publica un Aviso, su anuncio se descarta.
- **Avisos Presentes**: muestra las Rutas Críticas de los Workflows para los que se han publicado Avisos. Si un Workflow consume un Aviso, este se descarta y deja de estar presente.

Si ambos botones de filtro están activos, se incluyen los Avisos anunciados y publicados, pero se excluyen las dependencias que se han resuelto y cuyos Avisos se han consumido y ya no están presentes.

Si ambos botones de filtro están inactivos, se mostrarán las Rutas Críticas de todos los Workflows y dependencias, incluidos los Avisos que se han anunciado, que están presentes o que se han consumido.

## Referencias

### Ayuda Contextual

- [Configuración - Inventario - Tableros de Avisos](/configuration-inventory-notice-boards)
- [Plan Diario](/daily-plan)
  - [Plan Diario - Dependencias](/daily-plan-dependencies)
- [Recursos - Tableros de Avisos](/resources-notice-boards)
- [Configuración - Plan Diario](/settings-daily-plan)

### Base de Conocimientos del Producto

- [JS7 - Daily Plan](https://kb.sos-berlin.com/display/JS7/JS7+-+Daily+Plan)
- [JS7 - Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Notice+Boards)
  - [JS7 - Global Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Global+Notice+Boards)
  - [JS7 - Plannable Notice Boards](https://kb.sos-berlin.com/display/JS7/JS7+-+Plannable+Notice+Boards)
- [JS7 - Workflow Instructions - Dependencies](https://kb.sos-berlin.com/display/JS7/JS7+-+Workflow+Instructions+-+Dependencies)  
  - [JS7 - PostNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+PostNotices+Instruction)
  - [JS7 - ExpectNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+ExpectNotices+Instruction)
  - [JS7 - ConsumeNotices Instruction](https://kb.sos-berlin.com/display/JS7/JS7+-+ConsumeNotices+Instruction)
