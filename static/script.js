/* ===========================================================
 *  A. BLOQUE GENERAL (Común a todo el sistema)
 * ===========================================================*/
document.addEventListener("DOMContentLoaded", () => {

  /* ---------- A1. Variables globales ---------- */
  const initialTab = getInitialTab();           // Calcula la pestaña inicial
  let stockTable, historialTable, stockPtsTable; // Instancias DataTables

  /* ---------- A2. Funciones utilitarias ---------- */
  /** Devuelve la pestaña indicada en el hash (#) o “scrap” por defecto */
  function getInitialTab() {
    const hash = window.location.hash.substring(1);
    const validTabs = ['scrap', 'planificador', 'inventario'];
    return validTabs.includes(hash) ? hash : 'scrap';
  }

  /** Activa visualmente una pestaña y actualiza la URL sin recargar */
  function setActiveTab(tab) {
    // Elementos de sección y pestaña
    const scrapSection       = document.getElementById('scrapSection');
    const planificadorSection= document.getElementById('planificadorSection');
    const inventarioSection  = document.getElementById('inventarioSection');
    const tabScrap           = document.getElementById('tabScrap');
    const tabPlanificador    = document.getElementById('tabPlanificador');
    const tabInventario      = document.getElementById('tabInventario');

    // Limpia “active” de todas las secciones y pestañas
    [scrapSection, planificadorSection, inventarioSection,
     tabScrap, tabPlanificador, tabInventario].forEach(el => el.classList.remove('active'));

    // Activa la solicitada
    if (tab === 'scrap') {
      scrapSection.classList.add('active');  tabScrap.classList.add('active');
    } else if (tab === 'planificador') {
      planificadorSection.classList.add('active');  tabPlanificador.classList.add('active');
    } else if (tab === 'inventario') {
      inventarioSection.classList.add('active');  tabInventario.classList.add('active');
      // Carga diferida de tablas si aún no existen
      if (!$.fn.DataTable.isDataTable('#tablaStock')) {
        setTimeout(inicializarDataTablesInventario, 50);
      }
    }

    // Actualiza hash sin recargar
    if (window.location.hash !== `#${tab}`) {
      history.replaceState(null, null, `#${tab}`);
    }
  }

  /* ---------- A3. Listeners de navegación de pestañas ---------- */
  document.getElementById('tabScrap').addEventListener('click', () => setActiveTab('scrap'));
  document.getElementById('tabPlanificador').addEventListener('click', () => {
    setActiveTab('planificador');
    cargarMaquinasDisponibles();
  });
  document.getElementById('tabInventario').addEventListener('click', () => {
    setActiveTab('inventario');
    inicializarDataTablesInventario();            // Re‑inicializa al volver
  });

  /* ---------- A4. Inicialización global ---------- */
  setActiveTab(initialTab);                       // Pestaña seleccionada en la carga

  // Arranque condicional de componentes según la pestaña inicial
  if (initialTab === 'inventario') {
    inicializarDataTablesInventario();
  } else if (initialTab === 'planificador') {
    cargarMaquinasDisponibles();
  }

  // ===================================================
  // PARTE DE INVENTARIO
  // ===================================================

  /* ---- B1. Autocompletado para movimientos (PTs) ---- */
  function cargarAutocompletado() {
    fetch('/inventario/pts-disponibles')
      .then(res => res.json())
      .then(pts => {
        $('#codigoMovimiento').autocomplete({ source: pts, minLength: 3 });
      });
  }

  // Cambia placeholder y autocompletado según el tipo de movimiento
  document.getElementById('tipoMovimiento').addEventListener('change', function () {
    const codigoInput = document.getElementById('codigoMovimiento');
    if (this.value === 'ensamble') {
      codigoInput.placeholder = "Código de PT";
      cargarAutocompletado();
    } else {
      codigoInput.placeholder = "Código de pieza plástica";
      // Aquí podrías cargar autocompletado para piezas plásticas
    }
  });

  /* ---- B2. Inicialización de DataTables ---- */
  function inicializarDataTablesInventario() {

    // Elimina instancias previas
    [ {table: stockTable , id:'#tablaStock'     },
      {table: historialTable, id:'#tablaHistorial'},
      {table: stockPtsTable, id:'#tablaStockPts'} ].forEach(obj => {
        if (obj.table) { obj.table.destroy(); $(obj.id).empty().css('width','100%'); }
      });

    /* --- B2.1 Tabla STOCK de Piezas Plásticas --- */
    stockTable = $('#tablaStock').DataTable({
      ajax: { url: '/inventario/stock-actual', dataSrc: '',
              error: (xhr,e,t)=>console.error('Error loading stock:',e) },
      columns: [
        { data: 'codigo_pieza',        title:'Código' },
        { data: 'descripcion',         title:'Descripción',
          render: d=>d||'-- Sin descripción --' },
        { data: 'cantidad',            title:'Stock' },
        { data: 'fecha_actualizacion', title:'Última Actualización',
          render: d=>d?new Date(d).toLocaleDateString():'N/A' }
      ],
      responsive:true, autoWidth:true, paging:true, pageLength:10,
      language:{ url:'//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json' },
      order:[[3,'desc']]
    });

    /* --- B2.2 Tabla STOCK de Productos Terminados --- */
    stockPtsTable = $('#tablaStockPts').DataTable({
      ajax: { url: '/inventario/stock-actual-pts', dataSrc: '',
              error: (xhr,e,t)=>console.error('Error loading PT stock:',e) },
      columns: [
        { data: 'pt_codigo',                 title:'Código PT' },
        { data: 'descripcion',               title:'Descripción' },
        { data: 'cantidad_stock',            title:'Cantidad' },
        { data: 'fecha_ultima_actualizacion',title:'Última Actualización',
          render: d=>d?new Date(d).toLocaleDateString():'N/A' }
      ],
      responsive:true, autoWidth:true, paging:true, pageLength:10,
      language:{ url:'//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json' },
      order:[[3,'desc']]
    });

    /* --- B2.3 Tabla HISTORIAL de Movimientos --- */
    historialTable = $('#tablaHistorial').DataTable({
      ajax: { url:'/inventario/historial-movimientos', dataSrc:'' },
      columns: [
        { data:'fecha_registro', title:'Fecha',
          render: d=>d?new Date(d).toLocaleString():'N/A' },
        { data:'tipo',          title:'Tipo',
          render: d=>d?d.toUpperCase():'N/A' },
        { data:'codigo_pieza',  title:'Código' },
        { data:'descripcion',   title:'Descripción',
          render: d=>d||'--' },
        { data:'cantidad',      title:'Cantidad', className:'text-center' }
      ],
      responsive:true, autoWidth:true, paging:true, pageLength:10,
      language:{ url:'//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json' },
      order:[[0,'desc']]
    });
  }

    $(document).ready(function() {
      // Inicializar DataTables para stock, historial y stock de PTs.
      if (!$.fn.DataTable.isDataTable('#tablaStock')) {
          stockTable = $('#tablaStock').DataTable({
              ajax: {
                  url: '/inventario/stock-actual',
                  dataSrc: ''
              },
              columns: [
                  { data: 'codigo_pieza' },
                  { data: 'descripcion' },
                  { data: 'cantidad' },
                  { data: 'fecha_actualizacion' }
              ],
              language: {
                  url: '/static/es-ES.json'
              }
          });
      }

      if (!$.fn.DataTable.isDataTable('#tablaHistorial')) {
          historialTable = $('#tablaHistorial').DataTable({
              ajax: {
                  url: '/inventario/historial-movimientos',
                  dataSrc: ''
              },
              columns: [
                  { data: 'fecha_registro' },
                  { data: 'tipo' },
                  { data: 'codigo_pieza' },
                  { data: 'descripcion' },
                  { data: 'cantidad' }
              ],
              language: {
                  url: '/static/es-ES.json'
              }
          });
      }

      if (!$.fn.DataTable.isDataTable('#tablaStockPts')) {
          stockPtsTable = $('#tablaStockPts').DataTable({
              ajax: {
                  url: '/inventario/stock-actual-pts',
                  dataSrc: ''
              },
              columns: [
                  { data: 'pt_codigo' },
                  { data: 'descripcion' },
                  { data: 'cantidad_stock' },
                  { data: 'fecha_ultima_actualizacion' }
              ],
              language: {
                  url: '/static/es-ES.json'
              }
          });
      }

      cargarAutocompletado();

      // ========== FUNCIONALIDAD DE ELIMINACIÓN ==========
      let tablaAEliminar = null;

      window.mostrarModalEliminar = function(tabla) {  // Hacerla global
          tablaAEliminar = tabla;
          $('#codigoConfirmacion').val('');  // Limpiar input
          $('#modalEliminar').modal('show');
      };

      window.confirmarEliminacion = async function() {
        const codigo = $('#codigoConfirmacion').val();
        let endpoint = '';
        
        switch(tablaAEliminar) {
            case 'stock':
                endpoint = `/inventario/eliminar-stock-componentes?confirmacion=${encodeURIComponent(codigo)}`;
                break;
            case 'pts':
                endpoint = `/inventario/eliminar-pt?confirmacion=${encodeURIComponent(codigo)}`;
                break;
            case 'historial':
                endpoint = `/inventario/eliminar-historial?confirmacion=${encodeURIComponent(codigo)}`;
                break;
            default:
                mostrarError('Selección inválida');
                return;
        }
    
        try {
            const response = await fetch(endpoint, {
                method: 'DELETE',
                headers: {'Content-Type': 'application/json'},
            });
    
            const data = await response.json();
            
            if (!response.ok) throw new Error(data.detail || 'Error en la operación');
            
            mostrarExito(data.message);
            recargarTablaCorrespondiente();
            $('#modalEliminar').modal('hide');
            
        } catch (error) {
            mostrarError(error.message);
        }
    };

      // ========== FUNCIONES AUXILIARES ==========
      function recargarTablaCorrespondiente() {
          switch(tablaAEliminar) {
              case 'stock':
                  stockTable.ajax.reload();
                  break;
              case 'pts':
                  stockPtsTable.ajax.reload();
                  break;
              case 'historial':
                  historialTable.ajax.reload();
                  break;
          }
      }

      function mostrarExito(mensaje) {
          toastr.success(mensaje, 'Éxito', {timeOut: 3000});
      }

      function mostrarError(mensaje) {
          toastr.error(mensaje, 'Error', {timeOut: 5000});
      }

      // Función para copiar los datos de una tabla DataTables al portapapeles
      function copyTableToClipboard(tableId) {
        const tableElement = document.getElementById(tableId);
        if (!tableElement) {
          console.error(`La tabla con ID "${tableId}" no fue encontrada.`);
          alert(`Error: Tabla con ID "${tableId}" no encontrada.`);
          return;
        }

        // Obtener la instancia de DataTables
        const dataTable = $(`#${tableId}`).DataTable();

        // Obtener todos los datos de la tabla, respetando el orden actual (si aplica)
        // Usamos rows({ order: 'applied' }).data().toArray() para obtener los datos
        // de todas las filas, en el orden en que están actualmente ordenadas en la tabla.
        const allData = dataTable.rows({ order: 'applied' }).data().toArray();

        if (allData.length === 0) {
          alert(`La tabla "${tableId}" no contiene datos para copiar.`);
          return;
        }

        let clipboardText = '';

        // Obtener encabezados de la tabla visible (esto suele ser suficiente)
        const headers = tableElement.querySelectorAll('thead th');
        const headerRow = Array.from(headers).map(header => header.textContent.trim()).join('\t');
        clipboardText += headerRow + '\n';

        // Recorrer todos los datos obtenidos de DataTables
        allData.forEach(rowData => {
          const rowValues = [];
          // Acceder a los datos de cada columna basándonos en cómo DataTables los tiene internamente.
          // Esto asume que rowData es un objeto o un array y las definiciones de las columnas
          // en tu inicialización de DataTables (la propiedad 'data') corresponden
          // a las claves del objeto o los índices del array.

          // Aquí intentamos ser un poco más robustos al extraer los valores,
          // tratando de imitar las funciones de renderizado simples si es necesario.
          const columns = dataTable.settings().init().columns;

          columns.forEach(col => {
              let valueToCopy;
              const dataProp = col.data; // La propiedad 'data' definida en la columna DataTable

              // Intenta obtener el valor de la celda
                if (typeof dataProp === 'string' && rowData !== null && typeof rowData === 'object') {
                    valueToCopy = rowData[dataProp];
                } else if (typeof dataProp === 'number' && Array.isArray(rowData)) {
                    valueToCopy = rowData[dataProp];
                } else {
                    // Fallback o manejo si la propiedad 'data' no es una clave de objeto ni un índice de array
                    console.warn(`No se pudo extraer dato para columna "${col.title}". Propiedad 'data': ${dataProp}, Tipo de dato de fila: ${typeof rowData}`);
                    valueToCopy = ''; // Usa cadena vacía como fallback
                }

              // Aplicar un manejo básico para imitar renderizado simple (fechas, uppercase)
              // Esto es una simplificación; renderizados complejos requerirían lógica más avanzada.
                if (col.render) {
                  try {
                      // Intentamos aplicar la lógica de renderizado simple que observamos en tu código.
                      if (dataProp === 'fecha_actualizacion' || dataProp === 'fecha_registro') {
                          const dateObj = new Date(valueToCopy);
                            if (!isNaN(dateObj)) {
                                valueToCopy = (dataProp === 'fecha_registro') ? dateObj.toLocaleString() : dateObj.toLocaleDateString();
                            } else {
                                valueToCopy = 'N/A';
                            }
                      } else if (dataProp === 'tipo') {
                          valueToCopy = valueToCopy ? String(valueToCopy).toUpperCase() : 'N/A';
                      } else if (dataProp === 'descripcion') {
                            valueToCopy = valueToCopy || '-- Sin descripción --'; // o '--' para historial
                            if (tableId === 'tablaHistorial') valueToCopy = valueToCopy || '--';
                      }
                      // Para otros renderizados o si el anterior falla, usamos el valor sin procesar
                      valueToCopy = (valueToCopy === null || valueToCopy === undefined) ? '' : String(valueToCopy);

                  } catch (renderError) {
                      console.error(`Error aplicando renderizado para columna "${col.title}":`, renderError);
                        // Si el renderizado falla, usamos el valor sin procesar como fallback
                      valueToCopy = (valueToCopy === null || valueToCopy === undefined) ? '' : String(valueToCopy);
                  }
                } else {
                    // Si no hay renderizado, usamos el valor sin procesar
                    valueToCopy = (valueToCopy === null || valueToCopy === undefined) ? '' : String(valueToCopy);
                }


              rowValues.push(valueToCopy);
          });

          clipboardText += rowValues.join('\t') + '\n';
        });

        // Copiar el texto al portapapeles
        navigator.clipboard.writeText(clipboardText)
          .then(() => {
            alert(`Datos de la tabla "${tableId}" (${allData.length} filas) copiados al portapapeles. ¡Puedes pegarlos en Excel!`);
          })
          .catch(err => {
            console.error('Error al copiar al portapapeles:', err);
            alert('No se pudo copiar los datos al portapapeles. Asegúrate de que tu navegador soporte la API del Portapapeles y que la página esté servida a través de HTTPS si estás usando Chrome/Firefox.');
          });
      }

      $(document).ready(function() {

        // Event listeners para los botones de copiar
        $('#copyStockTableBtn').on('click', function() {
          copyTableToClipboard('tablaStock');
        });

        $('#copyStockPtsTableBtn').on('click', function() {
          copyTableToClipboard('tablaStockPts');
        });
          // Nuevo event listener para el botón de la tabla de consumo de componentes
        $('#copyConsumoTableBtn').on('click', function() {
          copyTableToClipboard('tablaConsumoComponentes');
        });
      });
          // Event listener para agregar filas a la tabla de plan de producción
    $('#agregarFilaBtnPlan').on('click', function() {
      const bulkTablePlan = document.getElementById('planProduccionTable');
      const tbody = bulkTablePlan.querySelector('tbody');
      const newRow = document.createElement('tr');
      newRow.innerHTML = '<td contenteditable="true"></td><td contenteditable="true"></td>';
      tbody.appendChild(newRow);
    });

    // Event listener para el botón "Calcular Consumo"
    $('#calcularConsumoBtn').on('click', async function() {
      const planProduccion = [];
      const bulkTablePlan = document.getElementById('planProduccionTable');
      if (bulkTablePlan) {
        const rows = bulkTablePlan.querySelectorAll('tbody tr');
        rows.forEach(row => {
          const cells = row.querySelectorAll('td');
          if (cells.length >= 2) {
            const ptCodigo = cells[0].textContent.trim().toUpperCase();
            const cantidadStr = cells[1].textContent.trim();
            const cantidad = parseInt(cantidadStr, 10);
            if (ptCodigo && !isNaN(cantidad)) {
              planProduccion.push({ pt_codigo: ptCodigo, cantidad });
            }
          }
        });
      }

      if (planProduccion.length === 0) {
        alert('Por favor, ingrese al menos un PT en el plan de producción.');
        return;
      }

      try {
        const response = await fetch('/inventario/calcular-consumo-pt', { // Necesitarás crear este endpoint en el backend
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan: planProduccion })
        });

        if (!response.ok) {
          const error = await response.json();
          console.error('Error al calcular el consumo:', error);
          alert(error.detail || 'Error al calcular el consumo de componentes.');
          return;
        }

        const data = await response.json();
        actualizarTablaConsumoComponentes(data); // Función para actualizar la tabla de consumo
      } catch (error) {
        console.error('Error de red al calcular el consumo:', error);
        alert('Error de red al calcular el consumo de componentes.');
      }
    });

    // Función para actualizar la tabla de consumo de componentes
    // Función para actualizar la tabla de consumo de componentes
    function actualizarTablaConsumoComponentes(data) {
      console.log("Data recibida para actualizar tabla consumo:", data); // Verifica los datos que llegan
    
      // Asegurarse de destruir la instancia existente si ya existe
      if ($.fn.DataTable.isDataTable('#tablaConsumoComponentes')) {
        console.log("DataTables ya inicializado para consumo componentes, destruyendo.");
        $('#tablaConsumoComponentes').DataTable().destroy();
        $('#tablaConsumoComponentes tbody').empty(); // Limpiar tbody después de destruir
      }
    
      console.log("Inicializando DataTables para consumo componentes con columnas actualizadas.");
      // Inicializamos DataTables con los datos recibidos
      const tabla = $('#tablaConsumoComponentes').DataTable({
        destroy: true,
        data: data,
        columns: [
          { data: 'componente_codigo', title: 'Componente' },
          { data: 'componente_descripcion', title: 'Descripción CMP', defaultContent: '--' },
          { data: 'pt_codigo', title: 'PT', className: 'text-center' },
          { data: 'pt_descripcion', title: 'Nombre PT', defaultContent: '--' },
          { data: 'cantidad_por_pt', title: 'Cantidad/PT', className: 'text-right', render: $.fn.dataTable.render.number(',', '.', 3) },
          { data: 'cantidad_total_requerida_este_pt', title: 'Total Requerido (Este PT)', className: 'text-right', render: $.fn.dataTable.render.number(',', '.', 3) },
          { data: 'stock_actual_inicial', title: 'Stock Actual Inicial', className: 'text-right', render: $.fn.dataTable.render.number(',', '.', 3) },
          { data: 'stock_restante_final', title: 'Stock Restante Final', className: 'text-right',
            render: function(data, type) {
              return type === 'display' && data !== undefined ? data.toFixed(3) : data;
            }
          }
        ],
        language: {
          url: '//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json'
        },
        order: [[0, 'asc']],
        paging: true,
        pageLength: 10,
        autoWidth: true,
        responsive: true,
        createdRow: function(row, data) {
          const alerta = data.alerta;
          const stockCell = $('td', row).eq(7);
          if (alerta === 'urgente') {
            stockCell.css({ 'background-color': 'red', color: 'white' });
          } else if (alerta === 'advertencia') {
            stockCell.css({ 'background-color': 'yellow', color: 'black' });
          } else if (alerta === 'ok') {
            stockCell.css({ 'background-color': 'green', color: 'white' });
          }
        },
        columnDefs: [
          {
            targets: [4, 5, 6, 7],
            render: function(data, type) {
              return type === 'display' && data !== undefined ? data.toFixed(3) : data;
            }
          }
        ]
      });
    
      console.log("DataTables inicializado/actualizado para consumo componentes.");
    
      // Funcionalidad de detalle: limpiar listeners y volver a asignar
      $('#tablaConsumoComponentes tbody').off('click', 'tr').on('click', 'tr', function() {
        const tr = $(this).closest('tr');
        const row = $('#tablaConsumoComponentes').DataTable().row(tr);
        const rowData = row.data();
    
        if (rowData) {
          if (row.child.isShown()) {
            row.child.hide();
          } else {
            // Construir la lista de PTs relacionados
            let relatedPtsHtml = '<ul>';
            if (rowData.related_pts && rowData.related_pts.length > 0) {
              rowData.related_pts.forEach(relatedPt => {
                relatedPtsHtml += `
                  <li>
                    <strong>${relatedPt.pt_codigo}:</strong>
                    ${relatedPt.pt_descripcion || '--'}
                    (Cantidad por unidad: ${relatedPt.cantidad_por_pt !== undefined ? relatedPt.cantidad_por_pt.toFixed(3) : '0.000'})
                    <br>
                    <span class="ml-3">Total consumido en plan: ${relatedPt.total_consumido_por_pt !== undefined ? relatedPt.total_consumido_por_pt.toFixed(3) : '0.000'}</span>
                  </li>`;
              });
            } else {
              relatedPtsHtml += '<li>No se encontró información de PTs relacionados en el plan.</li>';
            }
            relatedPtsHtml += '</ul>';
    
            // Generar el HTML completo para la vista de detalle
            const detailHtml = `
              <div class="component-detail">
                <h5>Detalle de ${rowData.componente_codigo}</h5>
                <ul>
                  <li><strong>Descripción Componente:</strong> ${rowData.componente_descripcion || '--'}</li>
                  <li><strong>Stock Actual Inicial del Componente:</strong> ${rowData.stock_actual_inicial !== undefined ? rowData.stock_actual_inicial.toFixed(3) : ''}</li>
                  <li><strong>Stock Restante Final del Componente (después de todo el plan):</strong> ${rowData.stock_restante_final !== undefined ? rowData.stock_restante_final.toFixed(3) : ''}</li>
                  <li><strong>Déficit Estimado Total:</strong> ${rowData.stock_restante_final < 0 ? Math.abs(rowData.stock_restante_final).toFixed(3) : '0.000'}</li>
                  <li><strong>Sobrante Estimado Total:</strong> ${rowData.stock_restante_final >= 0 ? rowData.stock_restante_final.toFixed(3) : '0.000'}</li>
                  <li><strong>Nivel de Alerta:</strong> <span class="stock-alert ${rowData.alerta}">${rowData.alerta ? rowData.alerta.toUpperCase() : '--'}</span></li>
                </ul>
                <h6>PTs en el plan que usan este componente:</h6>
                ${relatedPtsHtml}
              </div>
            `;
    
            // Mostrar los detalles
            row.child(detailHtml).show();
          }
        }
      });

      // Inicializar DataTables si aún no está inicializada
      if (!$.fn.DataTable.isDataTable('#tablaConsumoComponentes')) {
        $('#tablaConsumoComponentes').DataTable({
          language: {
            url: '//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json'
          },
          // Otras opciones de DataTables si son necesarias
        });
      } else {
        // Si ya está inicializada, redibujar la tabla para mostrar los nuevos datos
        $('#tablaConsumoComponentes').DataTable().draw();
      }
    }

    // Helper para limpiar la tabla de plan de producción (si es necesario)
    function resetearPlanProduccionTable() {
      const bulkTablePlan = document.getElementById('planProduccionTable');
      if (bulkTablePlan) {
        const tbody = bulkTablePlan.querySelector('tbody');
        tbody.innerHTML = '<tr><td contenteditable="true"></td><td contenteditable="true"></td></tr>';
      }
    }
      // ------------------------------
      // Sección: Plan de Producción (Bulk Input)
      // Input Table: #planProduccionTable
      // ------------------------------
      const planProduccionTable = document.getElementById("planProduccionTable");
      if (planProduccionTable) {
        planProduccionTable.addEventListener("paste", function(e) {
          e.preventDefault(); // Evita que se pegue todo en una sola celda
          const clipboardData = e.clipboardData || window.clipboardData;
          const pastedData = clipboardData.getData("text/plain");
          console.log("Datos pegados (plan de producción):", pastedData);

          // Dividir el texto pegado en filas
          const rows = pastedData.split(/\r?\n/).filter(row => row.trim() !== "");
          let newBodyHtml = "";
          rows.forEach(row => {
            // Intentar dividir por tabulación, luego por coma
            let cells = row.split(/\t/);
            if (cells.length < 2) { cells = row.split(/,/); }

            // Generar HTML para la nueva fila con celdas editables
            newBodyHtml += "<tr>";
            // Asegurarnos de que haya al menos dos celdas editables, incluso si se pega menos
            newBodyHtml += `<td contenteditable="true">${cells[0] ? cells[0].trim() : ""}</td>`;
            newBodyHtml += `<td contenteditable="true">${cells[1] ? cells[1].trim() : ""}</td>`;
            // Si quisieras permitir más columnas editables si se pegan, podrías añadir un loop aquí
            newBodyHtml += "</tr>";
          });

          // Reemplazar el contenido actual del tbody
          this.querySelector("tbody").innerHTML = newBodyHtml;

          // Opcional: Limpiar cualquier fila vacía inicial si solo hay una editable vacía
          const initialEmptyRow = this.querySelector("tbody tr");
           if (initialEmptyRow && initialEmptyRow.querySelectorAll('td[contenteditable="true"]').length === 2 &&
               initialEmptyRow.querySelectorAll('td').length === 2 && // Asegurarse de que son solo las 2 celdas iniciales
               initialEmptyRow.textContent.trim() === '') { // Y que están vacías
               if (rows.length > 0) { // Si pegamos datos, removemos la fila vacía inicial
                  // Ya reemplazamos el innerHTML, así que esto puede no ser necesario si la lógica anterior ya lo maneja.
                  // Revisa si después de pegar, hay filas vacías no deseadas y ajusta si es necesario.
               }
           }
        });
      }
      // ------------------------------
      // Sección: Registro de movimientos (Bulk)
      // Endpoint: /inventario/registrar-movimiento-bulk?tipo=...
      // ------------------------------
      const bulkTableMovimiento = document.getElementById("bulkTableMovimiento");
      if (bulkTableMovimiento) {
        bulkTableMovimiento.addEventListener("paste", function(e) {
          e.preventDefault(); // Evita que se pegue todo en una sola celda
          const clipboardData = e.clipboardData || window.clipboardData;
          const pastedData = clipboardData.getData("text/plain");
          console.log("Datos pegados (movimientos):", pastedData);
          
          // Dividir el texto pegado en filas
          const rows = pastedData.split(/\r?\n/).filter(row => row.trim() !== "");
          let newBodyHtml = "";
          rows.forEach(row => {
            let cells = row.split(/\t/);
            if (cells.length < 2) { cells = row.split(/,/); }
            newBodyHtml += "<tr>";
            newBodyHtml += `<td contenteditable="true">${cells[0] ? cells[0].trim() : ""}</td>`;
            newBodyHtml += `<td contenteditable="true">${cells[1] ? cells[1].trim() : ""}</td>`;
            newBodyHtml += "</tr>";
          });
          this.querySelector("tbody").innerHTML = newBodyHtml;
        });
      }

      // ------------------------------
      // Sección: Registro de conteos de piezas (Bulk)
      // Endpoint: /inventario/registrar-conteo-bulk
      // ------------------------------
      const bulkTable = document.getElementById("bulkTable");
      if (bulkTable) {
        bulkTable.addEventListener("paste", function(e) {
          e.preventDefault();
          const clipboardData = e.clipboardData || window.clipboardData;
          const pastedData = clipboardData.getData("text/plain");
          console.log("Datos pegados (piezas):", pastedData);
          
          const rows = pastedData.split(/\r?\n/).filter(row => row.trim() !== "");
          let newBodyHtml = "";
          rows.forEach(row => {
            let cells = row.split(/\t/);
            if (cells.length < 2) { cells = row.split(/,/); }
            newBodyHtml += "<tr>";
            newBodyHtml += `<td contenteditable="true">${cells[0] ? cells[0].trim() : ""}</td>`;
            newBodyHtml += `<td contenteditable="true">${cells[1] ? cells[1].trim() : ""}</td>`;
            newBodyHtml += "</tr>";
          });
          this.querySelector("tbody").innerHTML = newBodyHtml;
        });
      }

      // ------------------------------
      // Sección: Registro de conteos de PTs (Bulk)
      // Endpoint: /inventario/registrar-conteo-pt
      // ------------------------------
      const bulkTablePT = document.getElementById("bulkTablePT");
      if (bulkTablePT) {
        bulkTablePT.addEventListener("paste", function(e) {
          e.preventDefault();
          const clipboardData = e.clipboardData || window.clipboardData;
          const pastedData = clipboardData.getData("text/plain");
          console.log("Datos pegados (PTs):", pastedData);
          
          const rows = pastedData.split(/\r?\n/).filter(row => row.trim() !== "");
          let newBodyHtml = "";
          rows.forEach(row => {
            let cells = row.split(/\t/);
            if (cells.length < 2) { cells = row.split(/,/); }
            newBodyHtml += "<tr>";
            newBodyHtml += `<td contenteditable="true">${cells[0] ? cells[0].trim() : ""}</td>`;
            newBodyHtml += `<td contenteditable="true">${cells[1] ? cells[1].trim() : ""}</td>`;
            newBodyHtml += "</tr>";
          });
          this.querySelector("tbody").innerHTML = newBodyHtml;
        });
      }
    });

    // ------------------------------
    // Autocompletado para PTs en campo de código (usado en movimientos)
    // ------------------------------
    function cargarAutocompletado() {
      fetch('/inventario/pts-disponibles')
          .then(res => res.json())
          .then(pts => {
              $('#codigoMovimiento').autocomplete({
                  source: pts,
                  minLength: 3
              });
          });
    }

    // Actualizar select de tipo movimiento
    document.getElementById('tipoMovimiento').addEventListener('change', function() {
      const codigoInput = document.getElementById('codigoMovimiento');
      if (this.value === 'ensamble') {
          codigoInput.placeholder = "Código de PT";
          cargarAutocompletado();
      } else {
          codigoInput.placeholder = "Código de pieza plástica";
      }
    });

    // ------------------------------
    // Función para actualizar datos (tablas de consulta)
    // ------------------------------
    function actualizarDatosInventario() {
      if (stockTable) stockTable.ajax.reload(null, false);
      if (historialTable) historialTable.ajax.reload(null, false);
      if (stockPtsTable) stockPtsTable.ajax.reload(null, false);
    }

    // Funciones para actualizar las tablas (se mantienen sin cambios)
    function actualizarTablaStock(data) {
      if (stockTable) {
          stockTable.clear();
          data.forEach(item => {
              stockTable.row.add([
                  item.codigo_pieza,
                  item.descripcion,
                  item.cantidad,
                  new Date(item.fecha_actualizacion).toLocaleDateString()
              ]);
          });
          stockTable.draw();
      }
    }

    function actualizarTablaHistorial(data) {
      if (historialTable) {
          historialTable.clear();
          data.forEach(item => {
              historialTable.row.add([
                  new Date(item.fecha_registro).toLocaleString(),
                  item.tipo.toUpperCase(),
                  item.codigo_pieza,
                  item.descripcion,
                  item.cantidad
              ]);
          });
          historialTable.draw();
      }
    }

    function actualizarTablaStockPts(data) {
      if (stockPtsTable) {
          stockPtsTable.clear();
          data.forEach(item => {
              stockPtsTable.row.add([
                  item.pt_codigo,
                  item.descripcion,
                  item.cantidad_stock,
                  new Date(item.fecha_ultima_actualizacion).toLocaleDateString()
              ]);
          });
          stockPtsTable.draw();
      }
    }

    // ------------------------------
    // Sección: Registro de movimientos (Bulk)
    // Endpoint: /inventario/registrar-movimiento-bulk?tipo=...
    // ------------------------------
    document.getElementById('registrarMovimientoBulkBtn').addEventListener('click', async () => {
      let movimientos = [];
      const bulkTableMovimiento = document.getElementById('bulkTableMovimiento');
      if (bulkTableMovimiento) {
        const rows = bulkTableMovimiento.querySelectorAll('tbody tr');
        rows.forEach(row => {
          const cells = row.querySelectorAll('td');
          if (cells.length >= 2) {
            const codigo = cells[0].textContent.trim();
            const cantidadStr = cells[1].textContent.trim();
            const cantidad = parseInt(cantidadStr, 10);
            console.log("Fila detectada (movimientos):", { codigo, cantidad, cantidadStr });
            if (codigo && !isNaN(cantidad)) {
                movimientos.push({ codigo_pieza: codigo.toUpperCase(), cantidad });
            }
          }
        });
      }
      console.log("Datos a enviar (movimientos):", movimientos);
      if (movimientos.length === 0) {
        const registrarMovimientoButton = document.getElementById('registrarMovimientoBulkBtn');
        if (registrarMovimientoButton) {
          const errorDiv = document.createElement('div');
          errorDiv.className = 'error-mensaje';
          errorDiv.textContent = 'Ingrese al menos un movimiento válido';
          registrarMovimientoButton.insertAdjacentElement('afterend', errorDiv);
          setTimeout(() => errorDiv.remove(), 5000);
        } else {
          mostrarErrorInventario('Ingrese al menos un movimiento válido');
        }
        return;
      }
      const tipo = document.getElementById('tipoMovimiento').value;
      try {
        const response = await fetch('/inventario/registrar-movimiento-bulk?tipo=' + tipo, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ movimientos: movimientos })
        });
        if (!response.ok) {
          const error = await response.json();
          throw error;
        }
        const responseData = await response.json(); // Parsear la respuesta JSON

        if (responseData.advertencias && responseData.advertencias.length > 0) {
          const registrarMovimientoButton = document.getElementById('registrarMovimientoBulkBtn');
          if (registrarMovimientoButton) {
            const movimientoCard = registrarMovimientoButton.closest('.inventario-card');
            if (movimientoCard) {
              responseData.advertencias.forEach(advertencia => {
                const errorDiv = document.createElement('div');
                errorDiv.className = 'error-mensaje';
                errorDiv.textContent = advertencia;
                registrarMovimientoButton.insertAdjacentElement('afterend', errorDiv); // Insertar después del botón
                setTimeout(() => errorDiv.remove(), 5000);
              });
            } else {
              console.error("No se encontró el contenedor .inventario-card para el botón de movimiento.");
              responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
            }
          } else {
            console.error("No se encontró el botón de registrar movimiento.");
            responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
          }
        } else {
          actualizarDatosInventario();
          resetearBulkTableMovimiento();
          console.log("Registro de movimientos realizado con éxito.");
        }

      } catch (error) {
        const registrarMovimientoButton = document.getElementById('registrarMovimientoBulkBtn');
        if (registrarMovimientoButton) {
          const errorDiv = document.createElement('div');
          errorDiv.className = 'error-mensaje';
          errorDiv.textContent = error.detail || 'Error al registrar movimientos';
          registrarMovimientoButton.insertAdjacentElement('afterend', errorDiv);
          setTimeout(() => errorDiv.remove(), 5000);
        } else {
          mostrarErrorInventario(error.detail || 'Error al registrar movimientos');
        }
        console.error("Error en el registro de movimientos:", error);
      }
    });

    // Listener para agregar filas a la tabla editable de movimientos
    document.getElementById('agregarFilaBtnMovimiento').addEventListener('click', () => {
      const bulkTableMovimiento = document.getElementById('bulkTableMovimiento');
      const tbody = bulkTableMovimiento.querySelector('tbody');
      const newRow = document.createElement('tr');
      newRow.innerHTML = '<td contenteditable="true"></td><td contenteditable="true"></td>';
      tbody.appendChild(newRow);
    });

    // Helper para limpiar la tabla editable de movimientos
    function resetearBulkTableMovimiento() {
      const bulkTableMovimiento = document.getElementById('bulkTableMovimiento');
      if (bulkTableMovimiento) {
        const tbody = bulkTableMovimiento.querySelector('tbody');
        tbody.innerHTML = '<tr><td contenteditable="true"></td><td contenteditable="true"></td></tr>';
      }
    }

    // ------------------------------
    // Sección: Registro de conteos de piezas (Bulk)
    // Endpoint: /inventario/registrar-conteo-bulk
    // ------------------------------
    document.getElementById('registrarConteoBtn').addEventListener('click', async () => {
      let conteos = [];
      const bulkTable = document.getElementById('bulkTable');
      if (bulkTable) {
        const rows = bulkTable.querySelectorAll('tbody tr');
        rows.forEach(row => {
          const cells = row.querySelectorAll('td');
          if (cells.length >= 2) {
            const codigo = cells[0].textContent.trim();
            const cantidadStr = cells[1].textContent.trim();
            const cantidad = parseInt(cantidadStr, 10);
            console.log("Fila detectada (piezas):", { codigo, cantidad, cantidadStr });
            if (codigo && !isNaN(cantidad)) {
              conteos.push({ codigo_pieza: codigo.toUpperCase(), cantidad });
            }
          }
        });
      }
      console.log("Datos a enviar (piezas):", conteos);
      if (conteos.length === 0) {
        mostrarErrorInventario('Ingrese al menos un conteo válido');
        return;
      }
      try {
        const response = await fetch('/inventario/registrar-conteo-bulk', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ conteos: conteos }) // <---- ¡CAMBIO AQUÍ!
        });
        if (!response.ok) {
          const error = await response.json();
          console.error("Error Response from Backend:", error);
          console.log("Detalles del error:", JSON.stringify(error.detail, null, 2));
          throw error;
        }
        const responseData = await response.json();

        if (responseData.advertencias && responseData.advertencias.length > 0) {
          const registrarConteoButton = document.getElementById('registrarConteoBtn');
          if (registrarConteoButton) {
            const conteoCard = registrarConteoButton.closest('.inventario-card');
            if (conteoCard) {
              responseData.advertencias.forEach(advertencia => {
                const errorDiv = document.createElement('div');
                errorDiv.className = 'error-mensaje';
                errorDiv.textContent = advertencia;
                registrarConteoButton.insertAdjacentElement('afterend', errorDiv); // Insertar después del botón
                setTimeout(() => errorDiv.remove(), 5000);
              });
            } else {
              console.error("No se encontró el contenedor .inventario-card para el botón de conteo.");
              responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
            }
          } else {
            console.error("No se encontró el botón de registrar conteo.");
            responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
          }
        } else {
          actualizarDatosInventario();
          resetearBulkTable();
          console.log("Registro de conteos (piezas) realizado con éxito.");
        }
      } catch (error) {
        mostrarErrorInventario(JSON.stringify(error.detail) || 'Error al registrar conteos');
        console.error("Error en el registro de conteos (piezas):", error);
      }
    });

    // ------------------------------
    // Sección: Registro de conteos de PTs (Bulk)
    // Endpoint: /inventario/registrar-conteo-pt
    // ------------------------------
    document.getElementById('registrarConteoPtBtn').addEventListener('click', async () => {
      let conteosPT = [];
      const bulkTablePT = document.getElementById('bulkTablePT');
      if (bulkTablePT) {
        const rows = bulkTablePT.querySelectorAll('tbody tr');
        rows.forEach(row => {
          const cells = row.querySelectorAll('td');
          if (cells.length >= 2) {
            const codigo = cells[0].textContent.trim();
            const cantidadStr = cells[1].textContent.trim();
            const cantidad = parseInt(cantidadStr, 10);
            console.log("Fila detectada (PT):", { codigo, cantidad, cantidadStr });
            if (codigo && !isNaN(cantidad)) {
              conteosPT.push({ pt_codigo: codigo.toUpperCase(), cantidad });
            }
          }
        });
      }
      console.log("Datos a enviar (PT):", conteosPT);
      if (conteosPT.length === 0) {
        const registrarConteoPtButton = document.getElementById('registrarConteoPtBtn');
        if (registrarConteoPtButton) {
          const errorDiv = document.createElement('div');
          errorDiv.className = 'error-mensaje';
          errorDiv.textContent = 'Ingrese al menos un conteo válido para PT';
          registrarConteoPtButton.insertAdjacentElement('afterend', errorDiv);
          setTimeout(() => errorDiv.remove(), 5000);
        } else {
          mostrarErrorInventario('Ingrese al menos un conteo válido para PT');
        }
        return;
      }
      try {
        // Envolvemos la matriz en un objeto con la propiedad "pt_conteos"
        const response = await fetch('/inventario/registrar-conteo-pt', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ pt_conteos: conteosPT })
        });
        if (!response.ok) {
          const error = await response.json();
          console.error("Error Response from Backend (PT):", error);
          console.log("Detalles del error (PT):", JSON.stringify(error.detail, null, 2));
          throw error;
        }
        const responseData = await response.json();

        if (responseData.advertencias && responseData.advertencias.length > 0) {
          const registrarConteoPtButton = document.getElementById('registrarConteoPtBtn');
          if (registrarConteoPtButton) {
            const conteoPtCard = registrarConteoPtButton.closest('.inventario-card');
            if (conteoPtCard) {
              responseData.advertencias.forEach(advertencia => {
                const errorDiv = document.createElement('div');
                errorDiv.className = 'error-mensaje';
                errorDiv.textContent = advertencia;
                registrarConteoPtButton.insertAdjacentElement('afterend', errorDiv); // Insertar después del botón
                setTimeout(() => errorDiv.remove(), 5000);
              });
            } else {
              console.error("No se encontró el contenedor .inventario-card para el botón de conteo de PT.");
              responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
            }
          } else {
            console.error("No se encontró el botón de registrar conteo de PT.");
            responseData.advertencias.forEach(advertencia => mostrarErrorInventario(advertencia)); // Fallback
          }
        } else {
          actualizarDatosInventario();
          resetearBulkTablePT();
          console.log("Registro de conteos de PT realizado con éxito.");
        }
      } catch (error) {
        const registrarConteoPtButton = document.getElementById('registrarConteoPtBtn');
        if (registrarConteoPtButton) {
          const errorDiv = document.createElement('div');
          errorDiv.className = 'error-mensaje';
          errorDiv.textContent = error.detail || 'Error al registrar conteo de PT';
          registrarConteoPtButton.insertAdjacentElement('afterend', errorDiv);
          setTimeout(() => errorDiv.remove(), 5000);
        } else {
          mostrarErrorInventario(error.detail || 'Error al registrar conteo de PT');
        }
        console.error("Error en el registro de conteos de PT:", error);
      }
    });
    // ------------------------------
    // Event listeners para agregar filas a las tablas editables
    // ------------------------------
    document.getElementById('agregarFilaBtnMovimiento').addEventListener('click', () => {
      const bulkTableMovimiento = document.getElementById('bulkTableMovimiento');
      const tbody = bulkTableMovimiento.querySelector('tbody');
      const newRow = document.createElement('tr');
      newRow.innerHTML = '<td contenteditable="true"></td><td contenteditable="true"></td>';
      tbody.appendChild(newRow);
    });

    document.getElementById('agregarFilaBtn').addEventListener('click', () => {
      const bulkTable = document.getElementById('bulkTable');
      const tbody = bulkTable.querySelector('tbody');
      const newRow = document.createElement('tr');
      newRow.innerHTML = '<td contenteditable="true"></td><td contenteditable="true"></td>';
      tbody.appendChild(newRow);
    });

    document.getElementById('agregarFilaBtnPT').addEventListener('click', () => {
      const bulkTablePT = document.getElementById('bulkTablePT');
      const tbody = bulkTablePT.querySelector('tbody');
      const newRow = document.createElement('tr');
      newRow.innerHTML = '<td contenteditable="true"></td><td contenteditable="true"></td>';
      tbody.appendChild(newRow);
    });

    // Helpers para limpiar las tablas editables
    function resetearBulkTable() {
      const bulkTable = document.getElementById('bulkTable');
      if (bulkTable) {
        const tbody = bulkTable.querySelector('tbody');
        tbody.innerHTML = '<tr><td contenteditable="true"></td><td contenteditable="true"></td></tr>';
      }
    }

    function resetearBulkTablePT() {
      const bulkTablePT = document.getElementById('bulkTablePT');
      if (bulkTablePT) {
        const tbody = bulkTablePT.querySelector('tbody');
        tbody.innerHTML = '<tr><td contenteditable="true"></td><td contenteditable="true"></td></tr>';
      }
    }

    // ------------------------------
    // Helpers de inventario
    // ------------------------------
    function mostrarErrorInventario(mensaje) {
      const errorDiv = document.createElement('div');
      errorDiv.className = 'error-mensaje';
      errorDiv.textContent = mensaje;
      const registrarMovimientoButton = document.getElementById('registrarMovimientoBulkBtn');
      if (registrarMovimientoButton) {
        registrarMovimientoButton.parentNode.insertBefore(errorDiv, registrarMovimientoButton);
        setTimeout(() => errorDiv.remove(), 5000);
      } else {
        console.error("No se encontró el botón de registro de movimientos.");
        document.getElementById('inventarioSection').prepend(errorDiv); // Fallback
      }
    }
    function limpiarFormularioMovimiento() {
      document.getElementById('codigoMovimiento').value = '';
      document.getElementById('cantidadMovimiento').value = '';
    }
    // ====================================================================
    //  PLAN PRODUCCIÓN  – pegado, agregar fila, cálculo de totales + limpiar
    // ====================================================================
    const tblPlan = document.getElementById("planProduccionMensualTable");
    const MESES   = ["enero","febrero","marzo","abril","mayo","junio",
                    "julio","agosto","septiembre","octubre","noviembre","diciembre"];

    /* helper → convierte texto a número */
    function toNumber(str){
      if(!str) return 0;
      let clean = str.replace(/\s/g,"").replace(/(?<=\d)[.,](?=\d{3}\b)/g,"");
      clean = clean.replace(",",".");
      const n = parseFloat(clean);
      return isNaN(n) ? 0 : n;
    }

    /* ======== pegado Excel (tab / coma) ======== */
    tblPlan.addEventListener("paste", e=>{
      e.preventDefault();
      const txt   = (e.clipboardData||window.clipboardData).getData("text/plain");
      const filas = txt.split(/\r?\n/).filter(r=>r.trim());
      const html  = filas.map(f=>{
        let c=f.split(/\t/); if(c.length<15) c=f.split(/,/);
        while(c.length<15) c.push("");
        return "<tr>"+c.slice(0,15).map(v=>`<td contenteditable="true">${v.trim()}</td>`).join("")+"</tr>";
      }).join("");
      tblPlan.querySelector("tbody").innerHTML = html;
    });

    /* ======== agregar fila ======== */
    document.getElementById("agregarFilaPlanMensualBtn").onclick = ()=>{
      tblPlan.querySelector("tbody")
            .insertAdjacentHTML("beforeend",
              "<tr>"+ "<td contenteditable='true'></td>".repeat(15) +"</tr>");
    };

    /* ======== limpiar ======== */
    document.getElementById("limpiarPlanMensualBtn").onclick = ()=>{
      tblPlan.querySelector("tbody").innerHTML =
        "<tr>"+ "<td contenteditable='true'></td>".repeat(15) +"</tr>";
      document.getElementById("totalesPlanProduccion").innerHTML = "";
    };

    /* -------------------------------------------------------------- */
    /* obtiene el plan desde la tabla                                */
    /* -------------------------------------------------------------- */
    function obtenerPlanesDesdeTabla(){
      const arr=[];
      tblPlan.querySelectorAll("tbody tr").forEach(tr=>{
        const c=[...tr.children].map(td=>td.textContent.trim());
        if(c[0] && c[1]){
          arr.push({
            familia:c[0], code:c[1], name:c[2]||null,
            enero:toNumber(c[3]),  febrero:toNumber(c[4]),  marzo:toNumber(c[5]),
            abril:toNumber(c[6]),  mayo:   toNumber(c[7]),  junio: toNumber(c[8]),
            julio:toNumber(c[9]),  agosto: toNumber(c[10]), septiembre:toNumber(c[11]),
            octubre:toNumber(c[12]), noviembre:toNumber(c[13]), diciembre:toNumber(c[14])
          });
        }
      });
      return arr;
    }

    /* ======== botón: Calcular Totales ======== */
    document.getElementById("calcularPlanMensualBtn").onclick = async ()=>{
      const planes = obtenerPlanesDesdeTabla();
      if(!planes.length) return alert("No hay datos válidos");

      const res  = await fetch("/inventario/plan-totales",{
                  method:"POST",headers:{ "Content-Type":"application/json"},
                  body: JSON.stringify({ planes })});
      const data = await res.json();
      if(!res.ok) return alert(data.detail||"Error");

      pintarTotales(data);
    };

    /* ======== tabla de totales Familia-Mes ======== */
    function pintarTotales(data){
      const div = document.getElementById("totalesPlanProduccion");
      const famRows = data.familias.map(f=>{
        const cells = MESES.map(m=>`<td class="num">${f[m].toLocaleString()}</td>`).join("");
        return `<tr><th>${f.familia}</th>${cells}<th class="num">${f.total_familia.toLocaleString()}</th></tr>`;
      }).join("");

      const mesesCells = MESES.map(m=>`<th class="num">${data.totales_meses[m].toLocaleString()}</th>`).join("");
      div.innerHTML=`
        <div class="tabla-totales-container">
          <table class="tabla-totales" border="1">
            <thead>
            <tr><th rowspan="2">Familia</th><th colspan="12">Mes</th><th rowspan="2">Total Familia</th></tr>
            <tr><th>Ene</th><th>Feb</th><th>Mar</th><th>Abr</th><th>May</th><th>Jun</th>
                <th>Jul</th><th>Ago</th><th>Sep</th><th>Oct</th><th>Nov</th><th>Dic</th></tr>
            </thead>
            <tbody>
              ${famRows}
              <tr class="totales-meses">
                <th>TOTAL MESES</th>${mesesCells}
                <th class="num">${data.totales_meses.total_global.toLocaleString()}</th>
              </tr>
            </tbody>
          </table>
        </div>`;
    }
    /* -------------------------------------------------------------- */
    /* Utilidades generales                                           */
    /* -------------------------------------------------------------- */
    const MESES_ORDER = ["Enero","Febrero","Marzo","Abril","Mayo","Junio",
                        "Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
    const MESES_MAP   = {   // 3-letras ➜ nombre completo (minúsculas)
      ene:"enero", feb:"febrero", mar:"marzo", abr:"abril", may:"mayo", jun:"junio",
      jul:"julio", ago:"agosto",  sep:"septiembre", oct:"octubre", nov:"noviembre", dic:"diciembre"
    };

    /* -------------------------------------------------------------- */
    /* BOTÓN: Consumo Plástico  – ahora toma horas/máquina por mes    */
    /* -------------------------------------------------------------- */
    document.getElementById("calcularPlasticoBtn").onclick = async () => {
      const planes = obtenerPlanesDesdeTabla();
      if (!planes.length){ return alert("Plan vacío"); }

      /* -------- inputs generales ---------- */
      const maquinas    = +document.getElementById("numMaquinas").value || 0;
      let   eficiencia  = +document.getElementById("eficienciaLogym").value || 1;
      if (eficiencia>1) eficiencia/=100;

      /* -------- días hábiles -------------- */
      const diasHab = {};
      /* -------- horas/máquina ------------- */
      const horasMaquina = {};
      Object.entries(MESES_MAP).forEach(([abbr,mes])=>{
          diasHab[mes]        = +document.getElementById(`dias${abbr.toUpperCase()}`).value   || 0;
          horasMaquina[mes]   = +document.getElementById(`horas${abbr.toUpperCase()}`).value  || 0;
      });

      /* -------- llamada backend ----------- */
      const resp = await fetch("/inventario/consumo-plastico",{
          method:"POST",
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({ planes, dias_habiles:diasHab })   // backend sin cambio
      });
      const data = await resp.json();
      if(!resp.ok){ return alert(data.detail||"Error"); }

      /* -------- render completo ----------- */
      renderConsumoPlastico(
          data.detalles, data.resumen,
          maquinas, horasMaquina, eficiencia,
          data.horas_tonelaje, data.maq_tonelaje,
          data.personal, data.personal_resumen
      );
    };
    /* ===================  renderConsumoPlastico =================== */
    function renderConsumoPlastico(detalles, resumen,
                                  maquinas, horasMesDict, eficiencia,
                                  horasTonelaje, maqTonelaje,
                                  personalRows, personalResumen){
      /* -------- horas disponibles por mes ---------- */
      const dispTeoMes  = {};      // teóricas (sin eficiencia)
      const dispRealMes = {};      // reales   (con eficiencia)
      Object.values(MESES_MAP).forEach(m=>{
          dispTeoMes[m]  = maquinas * (horasMesDict[m]||0);
          dispRealMes[m] = dispTeoMes[m] * eficiencia;
      });

      /* -------- días de montaje por molde ---------- */
      const horasPorMolde={};
      resumen.forEach(r=>{
        if(!r.molde) return;
        if(!horasPorMolde[r.mes]) horasPorMolde[r.mes]={};
        horasPorMolde[r.mes][r.molde]=(horasPorMolde[r.mes][r.molde]||0)+(r.horas||0);
      });
      const diasMoldeRows=[];
      Object.keys(horasPorMolde).forEach(m=>{
        const hMes = horasMesDict[m.toLowerCase()]||0;
        Object.entries(horasPorMolde[m]).forEach(([molde,hrs])=>{
            const dias = hMes ? (hrs*24)/hMes : 0;
            diasMoldeRows.push({mes:m, molde, horas:hrs, dias});
        });
      });

      /* -------- balance por tonelaje --------------- */
      const maqCount={}; maqTonelaje.forEach(r=>maqCount[r.tonelaje]=r.maquinas);
      const balanceTonRows = horasTonelaje.map(r=>{
          const hMes = horasMesDict[r.mes.toLowerCase()]||0;
          const maq  = maqCount[r.tonelaje]||0;
          const disp = maq * hMes;
          const dispReal = disp * eficiencia;
          return {
            mes:r.mes, tonelaje:r.tonelaje, maquinas:maq,
            horas_disp:disp, horas_disp_real:dispReal,
            horas_req:r.horas, horas_falt:dispReal - r.horas
          };
      });

      /* ------------------------------------------------------------ */
      /* contenedor HTML (con la nueva tabla)                         */
      /* ------------------------------------------------------------ */
      const cont = document.getElementById("tablaConsumoContainer");
      cont.innerHTML = `
        <h5>Detalle por PT</h5>
        <table id="tblDetalle"  class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Resumen por Componente</h5>
        <table id="tblResumen" class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Días de Montaje por Molde</h5>
        <table id="tblDiasMolde" class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Horas requeridas por Tonelaje</h5>
        <table id="tblTonelaje" class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Balance por Tonelaje (c/eficiencia)</h5>
        <table id="tblBalanceTon" class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Personal requerido por PT / Mes</h5>
        <table id="tblPersonal" class="display" style="width:100%"></table>

        <h5 style="margin-top:25px;">Resumen de Personal (Fijo + Variable)</h5>
        <table id="tblPersonalRes" class="display" style="width:100%"></table>

        <div id="totalesMesPiezas" style="margin-top:25px;"></div>
        <div id="balanceHoras"    style="margin-top:25px;"></div>
        <div id="totalPersonal"   style="margin-top:25px;"></div>`; /* 🆕 */

      /* ---------- columnas DataTables ----------------------------- */
      const detalleCols = [
        {data:'mes',          title:'Mes'},
        {data:'pt_codigo',    title:'PT'},
        {data:'pt_desc',      title:'Descripción PT'},
        {data:'pieza_codigo', title:'Componente'},
        {data:'cmp_desc',     title:'Descripción CMP'},
        {data:'molde',        title:'Molde'},
        {data:'pc_hora',      title:'Pzs/Hr', className:'text-right',
          render:d=>d ? parseFloat(d).toLocaleString() : ''},
        {data:'cantidad',     title:'Piezas Totales', className:'text-right',
          render: $.fn.dataTable.render.number(',', '.', 2)},
        {data:'horas',        title:'Horas Req.', className:'text-right',
          render:d=>d ? d.toFixed(2) : ''}
      ];

      const resumenCols = [
        {data:'mes',          title:'Mes'},
        {data:'pieza_codigo', title:'Componente'},
        {data:'cmp_desc',     title:'Descripción CMP'},
        {data:'molde',        title:'Molde'},
        {data:'pc_hora',      title:'Pzs/Hr', className:'text-right',
          render:d=>d ? parseFloat(d).toLocaleString() : ''},
        {data:'cantidad',     title:'Piezas Totales', className:'text-right',
          render: $.fn.dataTable.render.number(',', '.', 2)},
        {data:'horas',        title:'Horas Req.', className:'text-right',
          render:d=>d ? d.toFixed(2) : ''}
      ];

      const diasCols = [
        {data:'mes',   title:'Mes'},
        {data:'molde', title:'Molde'},
        {data:'horas', title:'Horas Req.', className:'text-right',
          render:d=>d.toFixed(2)},
        {data:'dias',  title:'Días Montado', className:'text-right',
          render:d=>d.toFixed(1)}
      ];

      const tonCols = [
        {data:'mes',      title:'Mes'},
        {data:'tonelaje', title:'Tonelaje (T)'},
        {data:'horas',    title:'Horas Req.', className:'text-right',
          render:d=>d.toFixed(2)}
      ];

      const balCols = [
        {data:'mes',              title:'Mes'},
        {data:'tonelaje',         title:'Tn'},
        {data:'maquinas',         title:'# MAQ', className:'text-right'},
        {data:'horas_disp',       title:'Hrs Disp. Teóricas', className:'text-right',
          render:d=>d.toFixed(1)},
        {data:'horas_disp_real',  title:'Hrs Disp. Reales', className:'text-right',
          render:d=>d.toFixed(1)},
        {data:'horas_req',        title:'Hrs Requeridas', className:'text-right',
          render:d=>d.toFixed(1)},
        {data:'horas_falt',       title:'Hrs Faltantes', className:'text-right',
          render:d=>d.toFixed(1)}
      ];

      const personalCols = [
        {data:'mes',        title:'Mes'},
        {data:'pt_codigo',  title:'PT'},
        {data:'pt_desc',    title:'Descripción PT'},
        {data:'cantidad',   title:'Cantidad', className:'text-right',
          render:d=>d.toLocaleString()},
        {data:'piezas',     title:'PIEZAS (tc/h)', className:'text-right',
          render:d=>d ? d.toLocaleString() : ''},
        {data:'dl',         title:'DL', className:'text-right'},
        {data:'dias_hab',   title:'Días háb.', className:'text-right'},
        {data:'proporcion', title:'Personal (FTE)', className:'text-right',
          render:d=>d ? d.toFixed(2) : ''}
      ];

      const persResCols = [
        {data:'mes',title:'Mes'},
        {data:'fte_base',title:'FTE base',className:'text-right',render:d=>d.toFixed(2)},
        {data:'rotacion',title:'Rotación',className:'text-right',render:d=>d.toFixed(2)},
        {data:'ausentismo',title:'Ausentismo',className:'text-right',render:d=>d.toFixed(2)},
        {data:'eficiencia',title:'Eficiencia',className:'text-right',render:d=>d.toFixed(2)},
        {data:'no_calidad',title:'No calidad',className:'text-right',render:d=>d.toFixed(2)},
        {data:'var_total',title:'Total variable',className:'text-right',render:d=>d.toFixed(2)},
        {data:'fijo',title:'Personal fijo',className:'text-right'},
        {data:'proc_add',title:'Proc. adicionales',className:'text-right'},
        {data:'total',title:'TOTAL',className:'text-right'}
      ];

      /* ---------- inicialización DataTables ---------- */
      initDT('#tblDetalle' , detalles          , detalleCols, 300);
      initDT('#tblResumen' , resumen           , resumenCols, 250);
      initDT('#tblDiasMolde', diasMoldeRows    , diasCols   , 250,
            (row,data)=>{
              if (data.dias > 15)      $(row).css({'background':'#ffcccc'});
              else if (data.dias > 10) $(row).css({'background':'#fff7b2'});
            });
      initDT('#tblTonelaje', horasTonelaje    , tonCols    , 220);
      initDT('#tblBalanceTon', balanceTonRows , balCols    , 250,
            (row,data)=>{
              if (data.horas_falt < 0)
                $(row).css({'background':'#ffcccc'});   // déficit
            });
      initDT('#tblPersonal', personalRows, personalCols, 250);
      initDT('#tblPersonalRes', personalResumen, persResCols, 220);

      /* --------- balance global horas (con eficiencia) - VERSIÓN INTEGRADA ------------- */
      const totHorasMes = {};
      resumen.forEach(r => {
          if(r.molde) totHorasMes[r.mes] = (totHorasMes[r.mes] || 0) + (r.horas || 0);
      });

      /* --------- piezas totales por mes (solo con molde) --------- */
      const totMesPiezas = {};
      resumen.forEach(r => {
          if (r.molde && r.molde !== '0'){
              totMesPiezas[r.mes] = (totMesPiezas[r.mes] || 0) + r.cantidad;
          }
      });

      /* --------- total de personal por mes ------------------------- */
      // 1.  Sigue llenando el objeto mes-→personal como ya lo haces
      const totPersonalMes = {};
      personalResumen.forEach(r => {
          totPersonalMes[r.mes] = r.total;    // aquí guardas el valor mensual
      });

      // 2.  Obtén el arreglo con los valores mensuales de personal
      const personalPorMes = Object.values(totPersonalMes);

      // Crear estructura HTML mejorada para el balance INTEGRADO
      let htmlBal = `
          <div class="balance-horas-container">
              <h5 class="balance-title">
                  <span class="balance-icon">⚖️</span>
                  Balance Integral de Producción por Mes
                  <span class="efficiency-badge">Eficiencia: ${(eficiencia*100).toFixed(0)}%</span>
              </h5>
              <div class="balance-grid">
      `;

      MESES_ORDER.forEach(m => {
          const mesLower = m.toLowerCase();
          // Solo mostrar meses con datos
          if(totHorasMes[m] || totMesPiezas[m] || totPersonalMes[m]){
              const req = totHorasMes[m] || 0;
              const teo = dispTeoMes[mesLower] || 0;
              const real = dispRealMes[mesLower] || 0;
              const deficit = real - req;
              const ok = req <= real;
              const porcentajeUso = real > 0 ? (req / real * 100).toFixed(1) : 0;
              const porcentajeEficiencia = teo > 0 ? (real / teo * 100).toFixed(1) : 0;
              
              // Calcular maquila si hay déficit
              const maquila = !ok ? Math.abs(deficit).toFixed(1) : 0;
              
              // Obtener piezas y personal del mes
              const piezasMes = totMesPiezas[m] || 0;
              const personalMes = totPersonalMes[m] || 0;
              
              htmlBal += `
                  <div class="balance-card ${ok ? 'balance-ok' : 'balance-deficit'}">
                      <div class="balance-header">
                          <h6 class="balance-mes">${m}</h6>
                          <span class="balance-status">${ok ? '✅' : '❌'}</span>
                      </div>
                      
                      <!-- NUEVA SECCIÓN: Indicadores Clave -->
                      <div class="key-indicators">
                          <div class="indicator-item">
                              <span class="indicator-icon">🏭</span>
                              <div class="indicator-content">
                                  <span class="indicator-label">Piezas a Inyectar</span>
                                  <span class="indicator-value">${piezasMes.toLocaleString()}</span>
                              </div>
                          </div>
                          <div class="indicator-item">
                              <span class="indicator-icon">👥</span>
                              <div class="indicator-content">
                                  <span class="indicator-label">Personal Total</span>
                                  <span class="indicator-value">${personalMes}</span>
                              </div>
                          </div>
                      </div>
                      
                      <div class="balance-metrics">
                          <div class="metric-row">
                              <span class="metric-label">Horas Requeridas:</span>
                              <span class="metric-value required">${req.toFixed(1)} h</span>
                          </div>
                          
                          <div class="metric-row">
                              <span class="metric-label">Disponible Real:</span>
                              <span class="metric-value available">${real.toFixed(1)} h</span>
                          </div>
                          
                          <div class="metric-row">
                              <span class="metric-label">Disponible Teórico:</span>
                              <span class="metric-value theoretical">${teo.toFixed(1)} h</span>
                          </div>
                      </div>
                      
                      <div class="balance-visual">
                          <div class="progress-container">
                              <div class="progress-bar-bg">
                                  <div class="progress-bar-theoretical" style="width: 100%">
                                      <span class="progress-label">Teórico</span>
                                  </div>
                              </div>
                              <div class="progress-bar-bg">
                                  <div class="progress-bar-real" style="width: ${porcentajeEficiencia}%">
                                      <span class="progress-label">Real (${porcentajeEficiencia}%)</span>
                                  </div>
                              </div>
                              <div class="progress-bar-bg">
                                  <div class="progress-bar-required ${ok ? '' : 'exceeded'}" style="width: ${Math.min(porcentajeUso, 100)}%">
                                      <span class="progress-label">Usado (${porcentajeUso}%)</span>
                                  </div>
                              </div>
                          </div>
                      </div>
                      
                      <!-- NUEVA SECCIÓN: Métricas de Productividad -->
                      ${piezasMes > 0 && req > 0 ? `
                      <div class="productivity-metrics">
                          <div class="productivity-item">
                              <span class="productivity-label">Piezas por Hora:</span>
                              <span class="productivity-value">${(piezasMes / req).toFixed(0)}</span>
                          </div>
                          <div class="productivity-item">
                              <span class="productivity-label">Piezas por Persona:</span>
                              <span class="productivity-value">${personalMes > 0 ? (piezasMes / personalMes).toFixed(0) : '0'}</span>
                          </div>
                      </div>
                      ` : ''}
                      
                      <div class="balance-result">
                          ${ok ? 
                              `<div class="balance-surplus">
                                  <span class="result-label">Capacidad disponible:</span>
                                  <span class="result-value positive">+${deficit.toFixed(1)} h</span>
                              </div>` : 
                              `<div class="balance-deficit-info">
                                  <span class="result-label">Déficit:</span>
                                  <span class="result-value negative">${deficit.toFixed(1)} h</span>
                                  <div class="maquila-warning">
                                      ⚠️ Requiere maquila externa: <strong>${maquila} h</strong>
                                  </div>
                              </div>`
                          }
                      </div>
                  </div>
              `;
          }
      });

      // Calcular totales generales
      const totalPiezas = Object.values(totMesPiezas).reduce((a,b) => a+b, 0);
      const totalHorasReq = Object.values(totHorasMes).reduce((a,b) => a+b, 0);
      const totalHorasDisp = Object.values(dispRealMes).reduce((a,b) => a+b, 0);
      // 3.  Calcula el promedio correctamente
      const personalPromedio =
          personalPorMes.length > 0
              ? Math.round(
                    personalPorMes.reduce((acum, val) => acum + val, 0) /
                    personalPorMes.length
                )
              : 0;

      htmlBal += `
              </div>
              
              <div class="balance-summary">
                  <h6>Resumen General del Plan de Producción</h6>
                  <div class="summary-grid">
                      <div class="summary-item">
                          <span class="summary-icon">🏭</span>
                          <span class="summary-label">Total Piezas a Inyectar:</span>
                          <span class="summary-value">${totalPiezas.toLocaleString()}</span>
                      </div>
                      <div class="summary-item">
                          <span class="summary-icon">⏱️</span>
                          <span class="summary-label">Total Horas Requeridas:</span>
                          <span class="summary-value">${totalHorasReq.toFixed(1)} h</span>
                      </div>
                      <div class="summary-item">
                          <span class="summary-icon">🏭</span>
                          <span class="summary-label">Capacidad Real Total:</span>
                          <span class="summary-value">${totalHorasDisp.toFixed(1)} h</span>
                      </div>
                      <div class="summary-item">
                          <span class="summary-icon">👥</span>
                          <span class="summary-label">Personal Promedio:</span>
                          <span class="summary-value">${personalPromedio} personas/mes</span>
                      </div>
                      <div class="summary-item">
                          <span class="summary-icon">📊</span>
                          <span class="summary-label">Productividad Global:</span>
                          <span class="summary-value">${totalHorasReq > 0 ? (totalPiezas / totalHorasReq).toFixed(0) : '0'} pzs/hora</span>
                      </div>
                      <div class="summary-item">
                          <span class="summary-icon">${totalHorasReq <= totalHorasDisp ? '✅' : '❌'}</span>
                          <span class="summary-label">Estado General:</span>
                          <span class="summary-value ${totalHorasReq <= totalHorasDisp ? 'positive' : 'negative'}">
                              ${totalHorasReq <= totalHorasDisp ? 'Capacidad Suficiente' : 'Requiere Maquila Externa'}
                          </span>
                      </div>
                  </div>
              </div>
          </div>
      `;

      document.getElementById("balanceHoras").innerHTML = htmlBal;

      // Animar las barras de progreso después de insertar
      setTimeout(() => {
          const progressBars = document.querySelectorAll('.progress-bar-required, .progress-bar-real');
          progressBars.forEach(bar => {
              bar.style.transition = 'width 1s ease-out';
          });
      }, 100);

      // Ya no necesitamos mostrar las secciones separadas de piezas y personal
      // porque están integradas en el balance
      document.getElementById("totalesMesPiezas").style.display = 'none';
      document.getElementById("totalPersonal").style.display = 'none';
    }
    /* ---------- helper DataTable ---------------------------------- */
    function initDT(sel, data, cols, h, rowCb=null){
      const thead='<thead><tr>'+cols.map(c=>`<th>${c.title}</th>`).join('')+'</tr></thead>';
      $(sel).html(thead);
      $(sel).DataTable({
        data, columns:cols,
        paging:false, info:false,
        scrollY:h, scrollX:true, scrollCollapse:true,
        fixedHeader:true,
        dom:'Bfrtip',
        buttons:['copyHtml5'],
        rowCallback:rowCb||null,
        language:{url:'//cdn.datatables.net/plug-ins/1.13.4/i18n/es-ES.json'}
      });
    }
    // ====================================================================
    //  MEJORAS DE UX PARA CÁLCULO DE CONSUMO PLÁSTICO (CORREGIDO)
    // ====================================================================

    // Función para mostrar notificaciones elegantes
    function showNotification(message, type = 'info') {
        // Verificar si ya existe un contenedor de notificaciones
        let notificationContainer = document.getElementById('notification-container');
        if (!notificationContainer) {
            notificationContainer = document.createElement('div');
            notificationContainer.id = 'notification-container';
            notificationContainer.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                z-index: 9999;
            `;
            document.body.appendChild(notificationContainer);
        }

        const notification = document.createElement('div');
        notification.className = `notification notification-${type}`;
        notification.style.cssText = `
            min-width: 300px;
            padding: 16px 20px;
            border-radius: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            margin-bottom: 10px;
            transform: translateX(400px);
            transition: transform 0.3s ease;
            display: flex;
            align-items: center;
            gap: 12px;
        `;

        const colors = {
            'success': { bg: '#d4edda', color: '#155724', border: '#28a745' },
            'error': { bg: '#f8d7da', color: '#721c24', border: '#dc3545' },
            'warning': { bg: '#fff3cd', color: '#856404', border: '#ffc107' },
            'info': { bg: '#d1ecf1', color: '#0c5460', border: '#17a2b8' }
        };

        const style = colors[type] || colors.info;
        notification.style.backgroundColor = style.bg;
        notification.style.color = style.color;
        notification.style.borderLeft = `4px solid ${style.border}`;

        const icons = {
            'success': '✅',
            'error': '❌',
            'warning': '⚠️',
            'info': 'ℹ️'
        };

        notification.innerHTML = `
            <span style="font-size: 1.5rem;">${icons[type] || icons.info}</span>
            <span>${message}</span>
        `;
        
        notificationContainer.appendChild(notification);
        
        // Animación de entrada
        setTimeout(() => {
            notification.style.transform = 'translateX(0)';
        }, 10);
        
        // Remover después de 3 segundos
        setTimeout(() => {
            notification.style.transform = 'translateX(400px)';
            setTimeout(() => notification.remove(), 300);
        }, 3000);
    }

    // Mejorar el botón de calcular consumo plástico sin interferir con la funcionalidad existente
    document.addEventListener('DOMContentLoaded', function() {
        const calcularPlasticoBtn = document.getElementById("calcularPlasticoBtn");
        
        if (calcularPlasticoBtn) {
            // Guardar la función original
            const originalOnclick = calcularPlasticoBtn.onclick;
            
            // Reemplazar con versión mejorada
            calcularPlasticoBtn.onclick = async function(e) {
                // Prevenir múltiples clicks
                if (this.disabled) return;
                
                // Añadir estado de carga
                this.disabled = true;
                const originalHTML = this.innerHTML;
                this.innerHTML = '<span class="spinner"></span> Calculando...';
                this.style.opacity = '0.7';
                
                try {
                    // Llamar a la función original si existe
                    if (originalOnclick) {
                        await originalOnclick.call(this, e);
                    }
                    
                    // Mostrar notificación de éxito
                    setTimeout(() => {
                        showNotification('Cálculo de consumo plástico completado', 'success');
                        animateResults();
                    }, 500);
                    
                } catch (error) {
                    console.error('Error:', error);
                    showNotification('Error al calcular el consumo plástico', 'error');
                } finally {
                    // Restaurar botón
                    this.disabled = false;
                    this.innerHTML = originalHTML;
                    this.style.opacity = '1';
                }
            };
        }

        // Mejorar la interacción con las celdas editables
        setupEditableCells();
        
        // Añadir indicadores de scroll
        setupScrollIndicators();
        
        // Mejorar el botón de calcular totales
        const calcularTotalesBtn = document.getElementById("calcularPlanMensualBtn");
        if (calcularTotalesBtn) {
            const originalTotalesOnclick = calcularTotalesBtn.onclick;
            
            calcularTotalesBtn.onclick = async function(e) {
                if (this.disabled) return;
                
                this.disabled = true;
                const originalHTML = this.innerHTML;
                this.innerHTML = '<span class="spinner"></span> Calculando...';
                
                try {
                    if (originalTotalesOnclick) {
                        await originalTotalesOnclick.call(this, e);
                    }
                    showNotification('Totales calculados correctamente', 'success');
                } catch (error) {
                    showNotification('Error al calcular totales', 'error');
                } finally {
                    this.disabled = false;
                    this.innerHTML = originalHTML;
                }
            };
        }
    });

    // Función para animar la aparición de resultados
    function animateResults() {
        const resultContainers = [
            document.getElementById('totalesMesPiezas'),
            document.getElementById('balanceHoras'),
            document.getElementById('totalPersonal')
        ];
        
        const tables = document.querySelectorAll('#tablaConsumoContainer .dataTables_wrapper');
        
        [...resultContainers, ...tables].forEach((element, index) => {
            if (element && element.innerHTML.trim()) {
                element.style.opacity = '0';
                element.style.transform = 'translateY(20px)';
                
                setTimeout(() => {
                    element.style.transition = 'all 0.5s ease';
                    element.style.opacity = '1';
                    element.style.transform = 'translateY(0)';
                }, index * 100);
            }
        });
    }

    // Configurar celdas editables mejoradas
    function setupEditableCells() {
        const editableCells = document.querySelectorAll('#planProduccionMensualTable td[contenteditable="true"]');
        
        editableCells.forEach(cell => {
            // Efecto al enfocar
            cell.addEventListener('focus', function() {
                this.dataset.originalValue = this.textContent;
            });
            
            // Validar al salir del foco
            cell.addEventListener('blur', function() {
                const cellIndex = Array.from(this.parentNode.children).indexOf(this);
                
                // Si es una celda numérica (columnas 4-15)
                if (cellIndex >= 3) {
                    const value = this.textContent.trim();
                    if (value && !isNaN(value.replace(/[,.\s]/g, ''))) {
                        // Mantener el valor sin formato para facilitar el pegado
                        this.textContent = value;
                    } else if (value) {
                        this.textContent = '0';
                    }
                }
            });
            
            // Navegación mejorada con Enter y Tab
            cell.addEventListener('keydown', function(e) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const cells = Array.from(document.querySelectorAll('#planProduccionMensualTable td[contenteditable="true"]'));
                    const currentIndex = cells.indexOf(this);
                    const nextIndex = currentIndex + 1;
                    
                    if (nextIndex < cells.length) {
                        cells[nextIndex].focus();
                    } else {
                        this.blur();
                    }
                }
            });
        });
    }

    // Configurar indicadores de scroll
    function setupScrollIndicators() {
        const scrollContainers = document.querySelectorAll('.plan-table-container');
        
        scrollContainers.forEach(container => {
            const updateIndicators = () => {
                const maxScroll = container.scrollWidth - container.clientWidth;
                const currentScroll = container.scrollLeft;
                
                if (currentScroll > 0) {
                    container.classList.add('has-scroll-left');
                } else {
                    container.classList.remove('has-scroll-left');
                }
                
                if (currentScroll < maxScroll - 1) {
                    container.classList.add('has-scroll-right');
                } else {
                    container.classList.remove('has-scroll-right');
                }
            };
            
            container.addEventListener('scroll', updateIndicators);
            window.addEventListener('resize', updateIndicators);
            updateIndicators();
        });
    }

    // CSS adicional para los estilos de notificaciones y spinner
    const additionalStyles = document.createElement('style');
    additionalStyles.textContent = `
        /* Spinner de carga */
        .spinner {
            display: inline-block;
            width: 16px;
            height: 16px;
            border: 2px solid rgba(255,255,255,0.3);
            border-top-color: white;
            border-radius: 50%;
            animation: spin 0.8s linear infinite;
            vertical-align: middle;
            margin-right: 5px;
        }

        @keyframes spin {
            to { transform: rotate(360deg); }
        }

        /* Transiciones para resultados */
        #totalesMesPiezas,
        #balanceHoras,
        #totalPersonal,
        .dataTables_wrapper {
            transition: opacity 0.5s ease, transform 0.5s ease;
        }
        
        /* Mejora visual para celdas numéricas */
        .numeric-cell {
            font-family: 'Courier New', monospace;
            text-align: right;
        }
        
        /* Efecto de focus mejorado */
        td[contenteditable="true"]:focus {
            animation: focusPulse 0.3s ease;
        }
        
        @keyframes focusPulse {
            0% { transform: scale(1); }
            50% { transform: scale(1.02); }
            100% { transform: scale(1); }
        }
    `;

    document.head.appendChild(additionalStyles);

    // Función auxiliar para mejorar la visualización de las tablas de resultados
    function enhanceResultTables() {
        // Esta función se ejecutará después de que se creen las tablas DataTables
        const observer = new MutationObserver(function(mutations) {
            mutations.forEach(function(mutation) {
                if (mutation.addedNodes.length) {
                    mutation.addedNodes.forEach(function(node) {
                        if (node.nodeType === 1 && node.classList && node.classList.contains('dataTables_wrapper')) {
                            // Añadir efectos a las nuevas tablas
                            setTimeout(() => {
                                const wrapper = node;
                                wrapper.style.opacity = '0';
                                wrapper.style.transform = 'translateY(20px)';
                                
                                setTimeout(() => {
                                    wrapper.style.transition = 'all 0.5s ease';
                                    wrapper.style.opacity = '1';
                                    wrapper.style.transform = 'translateY(0)';
                                }, 100);
                            }, 10);
                        }
                    });
                }
            });
        });
        
        const targetNode = document.getElementById('tablaConsumoContainer');
        if (targetNode) {
            observer.observe(targetNode, { childList: true, subtree: true });
        }
    }

    // Ejecutar cuando el DOM esté listo
    document.addEventListener('DOMContentLoaded', enhanceResultTables);

    // Función para añadir tooltips informativos a los inputs de configuración
    function addInputTooltips() {
        const tooltipData = [
            { id: 'numMaquinas', text: 'Número total de máquinas disponibles para producción' },
            { id: 'horasPorMaquina', text: 'Horas mensuales disponibles por cada máquina' },
            { id: 'eficienciaLogym', text: 'Porcentaje de eficiencia del sistema LOGYM (1-100%)' }
        ];
        
        tooltipData.forEach(({ id, text }) => {
            const input = document.getElementById(id);
            if (input) {
                input.setAttribute('title', text);
                
                // Añadir indicador visual al hover
                input.addEventListener('mouseenter', function() {
                    this.style.borderColor = 'var(--accent-blue)';
                });
                
                input.addEventListener('mouseleave', function() {
                    if (this !== document.activeElement) {
                        this.style.borderColor = '';
                    }
                });
            }
        });
    }

    // Inicializar tooltips cuando el DOM esté listo
    document.addEventListener('DOMContentLoaded', addInputTooltips);

    // Función para mejorar la experiencia de pegado desde Excel
    function enhanceExcelPaste() {
        const table = document.getElementById('planProduccionMensualTable');
        if (!table) return;
        
        table.addEventListener('paste', function(e) {
            // Mostrar indicador visual de pegado exitoso
            const tbody = this.querySelector('tbody');
            tbody.style.backgroundColor = '#e8f2ff';
            setTimeout(() => {
                tbody.style.transition = 'background-color 0.5s ease';
                tbody.style.backgroundColor = '';
            }, 100);
            
            // Mostrar notificación
            setTimeout(() => {
                const rowCount = tbody.querySelectorAll('tr').length;
                showNotification(`Se pegaron ${rowCount} filas correctamente`, 'success');
            }, 200);
        });
    }

    document.addEventListener('DOMContentLoaded', enhanceExcelPaste);

    // Función para validar datos antes de calcular
    function validatePlanData() {
        const planes = obtenerPlanesDesdeTabla();
        
        if (!planes || planes.length === 0) {
            showNotification('No hay datos en la tabla. Por favor, ingrese o pegue los datos del plan.', 'warning');
            return false;
        }
        
        // Verificar que al menos un mes tenga datos
        let hasData = false;
        for (const plan of planes) {
            const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 
                          'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
            for (const mes of meses) {
                if (plan[mes] > 0) {
                    hasData = true;
                    break;
                }
            }
            if (hasData) break;
        }
        
        if (!hasData) {
            showNotification('No hay cantidades válidas en el plan. Verifique los datos ingresados.', 'warning');
            return false;
        }
        
        return true;
    }

    // Mejorar los botones de agregar y limpiar
    document.addEventListener('DOMContentLoaded', function() {
        // Botón agregar fila
        const agregarBtn = document.getElementById('agregarFilaPlanMensualBtn');
        if (agregarBtn) {
            const originalAgregar = agregarBtn.onclick;
            agregarBtn.onclick = function(e) {
                if (originalAgregar) originalAgregar.call(this, e);
                
                // Animar la nueva fila
                const tbody = document.querySelector('#planProduccionMensualTable tbody');
                const lastRow = tbody.lastElementChild;
                if (lastRow) {
                    lastRow.style.opacity = '0';
                    lastRow.style.transform = 'translateX(-20px)';
                    setTimeout(() => {
                        lastRow.style.transition = 'all 0.3s ease';
                        lastRow.style.opacity = '1';
                        lastRow.style.transform = 'translateX(0)';
                    }, 10);
                }
                
                showNotification('Fila agregada correctamente', 'info');
            };
        }
        
        // Botón limpiar
        const limpiarBtn = document.getElementById('limpiarPlanMensualBtn');
        if (limpiarBtn) {
            const originalLimpiar = limpiarBtn.onclick;
            limpiarBtn.onclick = function(e) {
                if (confirm('¿Está seguro de que desea limpiar toda la tabla?')) {
                    if (originalLimpiar) originalLimpiar.call(this, e);
                    showNotification('Tabla limpiada correctamente', 'info');
                }
            };
        }
    });

    // Función para resaltar valores críticos en los resultados
    function highlightCriticalValues() {
        // Esta función se ejecutará después de calcular el consumo plástico
        const observer = new MutationObserver(function(mutations) {
            // Buscar elementos con valores críticos en el balance de horas
            const balanceItems = document.querySelectorAll('#balanceHoras li');
            balanceItems.forEach(item => {
                const text = item.textContent;
                if (text.includes('❌')) {
                    item.style.borderLeftColor = 'var(--danger-red)';
                    item.style.borderLeftWidth = '4px';
                    item.style.borderLeftStyle = 'solid';
                } else if (text.includes('✅')) {
                    item.style.borderLeftColor = 'var(--success-green)';
                    item.style.borderLeftWidth = '4px';
                    item.style.borderLeftStyle = 'solid';
                }
            });
        });
        
        const balanceContainer = document.getElementById('balanceHoras');
        if (balanceContainer) {
            observer.observe(balanceContainer, { childList: true, subtree: true });
        }
    }

    document.addEventListener('DOMContentLoaded', highlightCriticalValues);
    // ====================================================================
    //  MEJORAS DE INTERACTIVIDAD PARA INPUTS DE CONFIGURACIÓN
    // ====================================================================

    document.addEventListener('DOMContentLoaded', function() {
        // Añadir tooltips a los inputs de horas
        const horasInputs = document.querySelectorAll('input[id^="horas"]');
        horasInputs.forEach(input => {
            const mes = input.id.replace('horas', '');
            input.setAttribute('placeholder', 'Horas/mes');
            input.setAttribute('title', `Horas disponibles por máquina en ${mes}`);
            
            // Guardar valor al cambiar
            input.addEventListener('change', function() {
                this.classList.add('saved');
                setTimeout(() => this.classList.remove('saved'), 1000);
                
                // Actualizar cálculos si es necesario
                updateCalculations();
            });
        });
        
        // Añadir tooltips a los inputs de días
        const diasInputs = document.querySelectorAll('input[id^="dias"]');
        diasInputs.forEach(input => {
            const mes = input.id.replace('dias', '');
            input.setAttribute('placeholder', 'Días');
            input.setAttribute('title', `Días hábiles en ${mes}`);
            
            input.addEventListener('change', function() {
                this.classList.add('saved');
                setTimeout(() => this.classList.remove('saved'), 1000);
            });
        });
        
        // Función para aplicar horas uniformes
        window.aplicarHorasUniformes = function() {
            const valor = prompt('Ingrese el valor de horas por máquina para todos los meses:', '534');
            if (valor && !isNaN(valor)) {
                horasInputs.forEach(input => {
                    input.value = valor;
                    input.classList.add('saved');
                    setTimeout(() => input.classList.remove('saved'), 1000);
                });
                showNotification(`Se aplicaron ${valor} horas/máquina a todos los meses`, 'success');
            }
        };
        
        // Función para aplicar días uniformes
        window.aplicarDiasUniformes = function() {
            const valor = prompt('Ingrese el valor de días hábiles para todos los meses:', '20');
            if (valor && !isNaN(valor)) {
                diasInputs.forEach(input => {
                    input.value = valor;
                    input.classList.add('saved');
                    setTimeout(() => input.classList.remove('saved'), 1000);
                });
                showNotification(`Se aplicaron ${valor} días hábiles a todos los meses`, 'success');
            }
        };
        
        // Mejorar la visualización de valores en las tablas
        function enhanceTableValues() {
            // Esperar a que se creen las tablas
            const observer = new MutationObserver(function(mutations) {
                mutations.forEach(function(mutation) {
                    if (mutation.addedNodes.length) {
                        // Buscar todas las celdas numéricas
                        const numericCells = document.querySelectorAll('.dataTables_wrapper td.text-right');
                        numericCells.forEach(cell => {
                            const value = parseFloat(cell.textContent.replace(/,/g, ''));
                            
                            // Resaltar valores grandes
                            if (value > 10000) {
                                cell.style.fontWeight = '700';
                                cell.style.color = '#2c3e50';
                            }
                            
                            // Resaltar valores críticos
                            if (cell.textContent.includes('-')) {
                                cell.style.color = 'var(--danger-red)';
                                cell.style.fontWeight = '700';
                            }
                        });
                    }
                });
            });
            
            const container = document.getElementById('tablaConsumoContainer');
            if (container) {
                observer.observe(container, { childList: true, subtree: true });
            }
        }
        
        enhanceTableValues();
        
        // Actualizar cálculos automáticamente
        function updateCalculations() {
            // Esta función se puede expandir para actualizar cálculos en tiempo real
            console.log('Valores de configuración actualizados');
        }
        
        // Añadir botones de acción rápida si no existen
        const configCard = document.querySelector('.config-card');
        if (configCard && !document.getElementById('botonesAccionRapida')) {
            const botonesDiv = document.createElement('div');
            botonesDiv.id = 'botonesAccionRapida';
            botonesDiv.style.cssText = `
                display: flex;
                gap: 10px;
                margin-top: 15px;
                padding: 15px;
                background: rgba(74, 144, 226, 0.05);
                border-radius: 8px;
            `;
            
            botonesDiv.innerHTML = `
                <button onclick="aplicarHorasUniformes()" class="action-button secondary small">
                    🔄 Aplicar horas uniformes
                </button>
                <button onclick="aplicarDiasUniformes()" class="action-button secondary small">
                    📅 Aplicar días uniformes
                </button>
            `;
            
            // Insertar después del grid de horas
            const horasGrid = configCard.querySelector('.dias-grid');
            if (horasGrid) {
                horasGrid.parentNode.insertBefore(botonesDiv, horasGrid.nextSibling);
            }
        }
        
        // Mejorar la legibilidad al hacer hover en valores
        document.addEventListener('mouseover', function(e) {
            if (e.target.matches('.dataTables_wrapper td.text-right')) {
                e.target.style.transform = 'scale(1.05)';
                e.target.style.transition = 'transform 0.2s ease';
            }
        });
        
        document.addEventListener('mouseout', function(e) {
            if (e.target.matches('.dataTables_wrapper td.text-right')) {
                e.target.style.transform = 'scale(1)';
            }
        });
    });

    // Función helper para formatear números con separadores de miles
    function formatNumber(num) {
        return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    }

    // Aplicar formato a números en las tablas
    document.addEventListener('DOMContentLoaded', function() {
        // Observar cambios en el contenedor de resultados
        const resultsObserver = new MutationObserver(function(mutations) {
            const tables = document.querySelectorAll('.dataTables_wrapper table');
            tables.forEach(table => {
                const cells = table.querySelectorAll('td');
                cells.forEach(cell => {
                    // Si la celda contiene solo números
                    if (/^\d+(\.\d+)?$/.test(cell.textContent.trim())) {
                        const value = parseFloat(cell.textContent);
                        if (value > 999) {
                            cell.textContent = formatNumber(value);
                            cell.style.fontWeight = '600';
                        }
                    }
                });
            });
        });
        
        const resultsContainer = document.getElementById('resultsContainer');
        if (resultsContainer) {
            resultsObserver.observe(resultsContainer, { childList: true, subtree: true });
        }
    });
  // ===================================================
  // PARTE DE ANÁLISIS DE SCRAP
  // ===================================================

  // Evento para el análisis de scrap
  document.getElementById('analizarBtn').addEventListener('click', function() {
    const codigosInput = document.getElementById('codigosInput').value;
    const mensajeDiv = document.getElementById('mensaje');
    const resultadosDiv = document.getElementById('resultados');

    // Limpiar mensajes y resultados previos
    mensajeDiv.textContent = '';
    resultadosDiv.innerHTML = '';

    if (!codigosInput) {
      mensajeDiv.textContent = 'Por favor, ingrese al menos un código.';
      return;
    }

    const codigos = codigosInput.split(',')
      .map(codigo => codigo.trim().toUpperCase())
      .filter(codigo => codigo !== "");

    fetch('/analisis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigos: codigos })
    })
    .then(response => {
      if (!response.ok) {
        return response.json().then(err => { throw new Error(err.detail || 'Error en la solicitud'); });
      }
      return response.json();
    })
    .then(data => {
      resultadosDiv.innerHTML = formatResults(data);
      // Inicializar DataTables en todas las tablas con la clase "datatable"
      $(resultadosDiv).find('.datatable').each(function() {
        if ($.fn.DataTable.isDataTable(this)) {
          $(this).DataTable().destroy(true);
        }
        $(this).DataTable({
          paging: false,
          searching: false,
          info: false,
          ordering: true,
          scrollY: '400px',
          scrollCollapse: true,
          scrollX: true,
          fixedHeader: true
        });
      });
      renderPlots(data);
    })
    .catch(error => {
      mensajeDiv.textContent = 'Error: ' + error.message;
    });
  });

  // Función que genera la sección de navegación rápida (Scrap)
  function formatNavigation(data) {
    let navHTML = '<div class="nav-rapida">';
    navHTML += '<h3>Navegación Rápida</h3>';
    navHTML += '<div class="nav-grid">';
    let items = Object.keys(data).map(codigo => {
      const codigoValido = codigo || "CODIGO_DESCONOCIDO";
      const descripcion = data[codigo].descripcion || 'Sin descripción';
      return `<li><a href="#pieza-${codigoValido.toLowerCase()}">${codigoValido} - ${descripcion}</a></li>`;
    });
    const mitad = Math.ceil(items.length / 2);
    const columna1 = items.slice(0, mitad).join('');
    const columna2 = items.slice(mitad).join('');
    navHTML += `<ul class="nav-columna">${columna1}</ul>`;
    navHTML += `<ul class="nav-columna">${columna2}</ul>`;
    navHTML += '</div></div><hr>';
    return navHTML;
  }

  // Función para generar el HTML de resultados del análisis (Scrap)
  function formatResults(data) {
    let html = formatNavigation(data);
    if (data.warnings) {
      html += `
          <div class="warning-section">
              <h3>⚠️ ${data.warnings.titulo}</h3>
              <p class="warning-header">${data.warnings.mensaje}</p>
              <ul class="lista-advertencias">
                  ${data.warnings.piezas.map(p => `<li>${p}</li>`).join('')}
              </ul>
          </div>
      `;
    }
    for (const codigo in data) {
      html += `<div class="resultado-item">
                 <a id="pieza-${codigo.toLowerCase()}"></a>
                 <h3>Pieza: ${codigo} - ${data[codigo].descripcion} - ${data[codigo].molde || 'No disponible'}</h3>
                 <h4>Scrap Global por Máquina</h4>` 
              + formatTableScrap(data[codigo].scrap_maquina) +
                 `<div id="fig_maquina_${codigo}" class="plot-container"></div>
                 <h4>Mejor Máquina</h4>` + formatKeyValue(data[codigo].mejor_maquina) +
                 `<h4>Scrap por Turno</h4>` + formatTableScrap(data[codigo].scrap_turno) +
                 `<div id="fig_turno_${codigo}" class="plot-container"></div>
                 <h4>Mejores Turnos</h4>` + formatTableScrap(data[codigo].mejores_turnos) +
                 `<h4>Scrap por Operador</h4>` + formatTableScrap(data[codigo].scrap_operador) +
                 `<div id="fig_operador_${codigo}" class="plot-container"></div>
                 <h4>Top 3 Operadores</h4>` + formatTableScrap(data[codigo].top3_operadores) +
                 `<h4>Mejor Operador</h4>` + formatKeyValue(data[codigo].mejor_operador) +
                 `<h4>Scrap por Tiempo Ciclo (TC REAL)</h4>` + formatTableScrap(data[codigo].scrap_tc) +
                 `<div id="fig_tc_${codigo}" class="plot-container"></div>
                 <h4>Mejor TC REAL</h4>` + formatTableScrap(data[codigo].mejor_tc) +
               `</div>`;
    }
    return html;
  }

  // Función para renderizar gráficos usando Plotly.js (Scrap)
  function renderPlots(data) {
    for (const codigo in data) {
      if (data[codigo].fig_maquina) {
        var figMaquina = JSON.parse(data[codigo].fig_maquina);
        Plotly.newPlot("fig_maquina_" + codigo, figMaquina.data, figMaquina.layout);
      }
      if (data[codigo].fig_turno) {
        var figTurno = JSON.parse(data[codigo].fig_turno);
        Plotly.newPlot("fig_turno_" + codigo, figTurno.data, figTurno.layout);
      }
      if (data[codigo].fig_operador) {
        var figOperador = JSON.parse(data[codigo].fig_operador);
        Plotly.newPlot("fig_operador_" + codigo, figOperador.data, figOperador.layout);
      }
      if (data[codigo].fig_tc) {
        var figTc = JSON.parse(data[codigo].fig_tc);
        Plotly.newPlot("fig_tc_" + codigo, figTc.data, figTc.layout);
      }
    }
  }

  // Función para generar el HTML de una tabla a partir de registros de scrap
  function formatTableScrap(records) {
    if (!records || records.length === 0) {
        return '<p>No hay datos disponibles.</p>';
    }
    const headers = Object.keys(records[0]);
    let html = '<div class="scrollable-table"><table class="datatable">';
    html += '<thead><tr>';
    headers.forEach(header => {
        html += `<th>${header}</th>`;
    });
    html += '</tr></thead><tbody>';
    records.forEach(record => {
        html += '<tr>';
        headers.forEach(header => {
            if (header === 'Porcentaje_Scrap') {
                const valor = parseFloat(record[header]);
                html += `<td>${!isNaN(valor) ? valor.toFixed(3) + '%' : '-'}</td>`;
            } else {
                html += `<td>${record[header] != null ? record[header] : '-'}</td>`;
            }
        });
        html += '</tr>';
    });
    html += '</tbody></table></div>';
    return html;
  }

  // Función para formatear un objeto (clave: valor) en una lista HTML (Scrap)
  function formatKeyValue(record) {
    if (!record || Object.keys(record).length === 0) {
      return '<p>No hay datos disponibles.</p>';
    }
    let html = '<ul>';
    for (const key in record) {
      html += `<li><strong>${key}:</strong> ${record[key]}</li>`;
    }
    html += '</ul>';
    return html;
  }

  // ===================================================
  // PARTE DEL PLANIFICADOR
  // ===================================================

  /** Solicita la lista de máquinas disponibles y genera el checklist HTML */
  function cargarMaquinasDisponibles() {
    fetch('/maquinas_disponibles')
      .then(r => { if(!r.ok) throw new Error(`Error HTTP: ${r.status}`); return r.json(); })
      .then(data => {
        if (!data.maquinas || !Array.isArray(data.maquinas)) throw new Error('Formato de respuesta inválido');
        const container = document.getElementById('maquinasChecklist');
        if (!container) throw new Error('Contenedor de máquinas no encontrado');

        container.innerHTML = data.maquinas.length
          ? data.maquinas.map(m => `
              <label class="maquina-item">
                <input type="checkbox" value="${m}" class="maquina-checkbox">
                <span>${m}</span>
              </label>`).join('')
          : '<p class="no-maquinas">No hay máquinas registradas</p>';
      })
      .catch(err => { console.error("Error:", err); alert('Error cargando máquinas: ' + err.message); });
  }

  // Evento para generar campos de demanda y capacidad
  document.getElementById('generarCamposBtn').addEventListener('click', function() {
    const piezasInput = document.getElementById('piezasPlanificador').value;
    const demandaContainer = document.getElementById('demandaContainer');
    const capacidadContainer = document.getElementById('capacidadContainer');

    // Obtener máquinas seleccionadas
    const checkboxes = document.querySelectorAll('.maquina-checkbox:checked');
    const maquinas = Array.from(checkboxes).map(cb => cb.value);

    // Validaciones
    if (!piezasInput) {
      alert('Por favor, ingrese las piezas.');
      return;
    }
    if (maquinas.length === 0) {
      alert('Por favor, seleccione al menos una máquina.');
      return;
    }

    // Limpiar contenedores
    demandaContainer.innerHTML = '';
    capacidadContainer.innerHTML = '';

    // Crear campos de demanda
    const demandaTitle = document.createElement('h3');
    demandaTitle.textContent = 'Demanda por Pieza';
    demandaContainer.appendChild(demandaTitle);
    piezasInput.split(',')
      .map(p => p.trim().toUpperCase())
      .filter(p => p !== "")
      .forEach(pieza => {
        const group = document.createElement('div');
        group.className = 'field-group';
        group.innerHTML = `
          <label>Demanda para ${pieza}:</label>
          <input type="number" id="demanda_${pieza}" value="1000">
        `;
        demandaContainer.appendChild(group);
      });

    // Crear campos de capacidad
    const capacidadTitle = document.createElement('h3');
    capacidadTitle.textContent = 'Capacidad por Máquina';
    capacidadContainer.appendChild(capacidadTitle);
    maquinas.forEach(maquina => {
      const group = document.createElement('div');
      group.className = 'field-group';
      group.innerHTML = `
        <label>Capacidad para la máquina ${maquina}:</label>
        <input type="number" id="capacidad_${maquina}" value="3500">
      `;
      capacidadContainer.appendChild(group);
    });
  });

  // Evento para optimizar producción
  document.getElementById('planificarBtn').addEventListener('click', function() {
    const piezasInput = document.getElementById('piezasPlanificador').value;
    const mensajeDiv = document.getElementById('planificadorMensaje');
    const resultadosDiv = document.getElementById('planificadorResultados');

    // Resetear mensajes y resultados previos
    mensajeDiv.textContent = '';
    resultadosDiv.innerHTML = '';

    // Procesar piezas
    const piezas = piezasInput.split(',')
      .map(p => p.trim().toUpperCase())
      .filter(p => p !== "");

    // Validar piezas
    if (piezas.length === 0) {
      mensajeDiv.textContent = 'Por favor, ingrese al menos una pieza válida.';
      return;
    }

    // Obtener máquinas seleccionadas
    const checkboxes = document.querySelectorAll('.maquina-checkbox:checked');
    const maquinas = Array.from(checkboxes).map(cb => cb.value);
    if (maquinas.length === 0) {
      mensajeDiv.textContent = 'Por favor, seleccione al menos una máquina.';
      return;
    }

    // Recopilar datos de demanda y capacidad
    const demanda = {};
    piezas.forEach(pieza => {
      const input = document.getElementById(`demanda_${pieza}`);
      if (input) demanda[pieza] = parseInt(input.value) || 0;
    });
    const capacidad = {};
    maquinas.forEach(maquina => {
      const input = document.getElementById(`capacidad_${maquina}`);
      if (input) capacidad[maquina] = parseInt(input.value) || 0;
    });

    // Enviar datos al backend
    fetch('/planificador', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ piezas, maquinas, demanda, capacidad })
    })
    .then(response => {
      if (!response.ok) {
        return response.json().then(err => { 
          throw new Error(err.detail || 'Error en la solicitud'); 
        });
      }
      return response.json();
    })
    .then(data => {
      resultadosDiv.innerHTML = formatPlanificadorResults(data, piezas);
      
      // Llamar a cargarInformacionAdicional después de actualizar el DOM
      cargarInformacionAdicional(piezas);

      // Inicializar la tabla principal (excluyendo las combinaciones omitidas)
      const mainTable = resultadosDiv.querySelector('.datatable:not(.omitidos-table)');
      if (mainTable) {
        $.fn.dataTable.ext.order['orden-original'] = function(settings, col) {
          return this.api().column(col, {order: 'index'}).nodes().map(function(node) {
            return $(node).data('orden-original') || 0;
          });
        };
        const dataTable = new DataTable(mainTable, {
          paging: false,
          searching: false,
          info: false,
          ordering: true,
          scrollY: '800px',
          scrollCollapse: true,
          scrollX: true,
          fixedHeader: true,
          columnDefs: [
            { 
              targets: 0,
              type: 'orden-original',
              orderDataType: 'orden-original',
              render: function(data, type, row) {
                return type === 'sort' ? row.__ordenOriginal : data;
              }
            },
            { 
              targets: [3, 4, 8],
              type: 'num-fmt',
              render: DataTable.render.number(',', '.', 0)
            },
            {
              targets: 5,
              type: 'num',
              render: function(data) {
                return data ? parseFloat(data).toFixed(2) + '%' : '-';
              }
            },
            {
              targets: 6,
              render: function(data) {
                return data ? data + 's' : '-';
              }
            },
            {
              targets: 7,
              type: 'num',
              render: function(data) {
                return data ? parseFloat(data).toFixed(2) + '%' : '-';
              }
            }
          ]
        });
        $('#selectorFiltro').off('change').on('change', function() {
          if (this.value === 'original') {
            dataTable.order([0, 'asc']).draw();
          } else {
            dataTable.order([]).draw();
          }
        });
      }

      // Inicializar tabla de combinaciones omitidas si existe
      const omitidosTable = resultadosDiv.querySelector('.omitidos-table');
      if (omitidosTable) {
        new DataTable(omitidosTable, {
          paging: true,
          pageLength: 10,
          lengthMenu: [10, 25, 50],
          ordering: true,
          scrollY: '300px',
          scrollCollapse: true,
          columns: [
            null,
            { type: 'num' },
            null
          ]
        });
      }

      // Renderizar gráfico si se recibe
      if (data.grafico) {
        const fig = JSON.parse(data.grafico);
        const graphDiv = document.getElementById('graficoPlanificador');
        if (graphDiv) {
          graphDiv.innerHTML = '';
          Plotly.newPlot(graphDiv, fig.data, fig.layout);
        }
      }
    })
    .catch(error => {
      mensajeDiv.textContent = 'Error: ' + error.message;
    });
  });

  // Función para generar el HTML de los resultados del planificador
  function formatPlanificadorResults(data, piezas) {
    let html = '<h2>Resultados del Planificador</h2>';
    html += '<h3>Asignación</h3>';
    html += formatTablePlanificador(data.tabla, piezas);
    html += `
        <div class="scrap-global">
            <strong>Scrap Promedio Global:</strong> 
            ${data.scrap_global || 0}%
        </div>
    `;
    if (data.grafico) {
      html += '<div id="graficoPlanificador" class="plot-container"></div>';
    }

    // Siempre incluir la sección de la matriz máquina-molde
    html += `
      <div class="matriz-section">
        <h3>Matriz Máquina-Molde por Código</h3>
        <div id="matrizPorCodigo"></div>
      </div>
    `;

    // Solo mostrar el resumen de no planificados si hay warnings
    if (data.warnings && data.warnings.length > 0) {
      html += `
        <div class="warning-section">
          <h3>Resumen de Códigos No Planificados</h3>
          <div id="detallesNoPlanificados"></div>
        </div>
      `;
    }

    return html;
  }

  // Función para generar el HTML de la tabla del planificador
  function formatTablePlanificador(records, ordenPiezas) {
    if (!records || records.length === 0) {
      return '<p>No hay datos disponibles.</p>';
    }
    let html = `
      <div class="filtro-container">
        <label>Ordenar por:</label>
        <select id="selectorFiltro" class="filtro-select">
          <option value="original">Orden de entrada</option>
          <option value="columnas">Orden por columnas</option>
        </select>
      </div>
    `;
    const ordenIndex = new Map();
    ordenPiezas.forEach((pieza, index) => {
      ordenIndex.set(pieza, index);
    });
    const recordsConOrden = records.map(record => ({
      ...record,
      __ordenOriginal: ordenIndex.get(record.Pieza) || 0
    }));
    const columnOrder = ["Pieza", "Descripción", "Maquina", "Produccion", "Veces_Producidas", "Scrap_Promedio", "Mejor_TC", "Scrap_TC", "Registros_TC"];
    html += '<div class="scrollable-table">';
    html += '<table class="datatable">';
    html += '<thead><tr>';
    columnOrder.forEach(header => {
      html += `<th>${header}</th>`;
    });
    html += '</tr></thead><tbody>';
    recordsConOrden.forEach(record => {
      html += '<tr>';
      columnOrder.forEach(key => {
        let contenido = '-';
        switch(key) {
          case "Pieza":
            const codigo = (record.Pieza || record.CODIGO).trim().toUpperCase();
            contenido = `<a href="#pieza-${codigo.toLowerCase()}" class="pieza-link">${codigo}</a>`;
            html += `<td data-orden-original="${record.__ordenOriginal}">${contenido}</td>`;
            break;
          case "Produccion":
          case "Veces_Producidas":
          case "Registros_TC":
            contenido = record[key] ? `${parseFloat(record[key]).toFixed(1)}` : '-';
            html += `<td>${contenido}</td>`;
            break;
          case "Scrap_Promedio":
          case "Scrap_TC":
            contenido = record[key] ? `${parseFloat(record[key]).toFixed(2)}%` : '-';
            html += `<td>${contenido}</td>`;
            break;
          case "Mejor_TC":
            contenido = record[key] ? `${parseFloat(record[key]).toFixed(1)}s` : '-';
            html += `<td>${contenido}</td>`;
            break;
          default:
            contenido = record[key] || '-';
            html += `<td>${contenido}</td>`;
            break;
        }
      });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    return html;
  }

  // Función para formatear combinaciones omitidas (Planificador)
  function formatOmittedCombinations(warnings) {
    const combinations = [];
    warnings.forEach(warning => {
      const lines = warning.split('\n');
      lines.forEach(line => {
        const match = line.match(/-\s+([A-Z0-9]+):\s+((\d+,\s*)+[\d]+)/);
        if (match) {
          const pieza = match[1];
          const maquinas = match[2].split(/,\s*/);
          maquinas.forEach(maquina => {
            combinations.push({
              Pieza: pieza,
              Máquina: maquina.trim()
            });
          });
        }
      });
    });
    if (combinations.length === 0) {
      return '<div class="no-combinations">No se detectaron combinaciones omitidas</div>';
    }
    let html = '<div class="scrollable-table omitted-combinations">';
    html += '<table class="omitidos-table">';
    html += '<thead><tr><th>Pieza</th><th>Máquina</th><th>Motivo</th></tr></thead><tbody>';
    combinations.forEach(comb => {
      html += `
        <tr>
          <td>${comb.Pieza}</td>
          <td data-order="${comb.Máquina}">${comb.Máquina}</td>
          <td>Sin datos históricos</td>
        </tr>
      `;
    });
    html += '</tbody></table></div>';
    return html;
  }
  function cargarInformacionAdicional(piezas) {
    const matrizDiv = document.getElementById('matrizPorCodigo');
    const noPlanificadosDiv = document.getElementById('detallesNoPlanificados');

    piezas.forEach(codigo => {
      Promise.all([
        fetch(`/obtener-descripcion/${codigo}`).then(r => r.json()),
        fetch(`/matriz-maquina-molde/${codigo}`).then(r => r.json())
      ]).then(([descInfo, matrizInfo]) => {
        // Mostrar matriz
        const matrizHTML = `
          <div class="matriz-item">
            <h4>${codigo} - ${descInfo.descripcion}</h4>
            <p><strong>Molde:</strong> ${descInfo.molde}</p>
            <p><strong>Máquinas válidas:</strong> ${matrizInfo.maquinas_validas.join(', ') || 'Ninguna'}</p>
          </div>
        `;
        matrizDiv.innerHTML += matrizHTML;

        // Verificar si fue planificado
        const planificado = document.querySelector(`.datatable td a[href="#pieza-${codigo.toLowerCase()}"]`);
        if (!planificado) {
          let motivo = "Motivo no determinado";
          if (!descInfo.molde || descInfo.molde === "Sin molde") {
            motivo = "No tiene molde definido";
          } else if (!matrizInfo.maquinas_validas || matrizInfo.maquinas_validas.length === 0) {
            motivo = "No tiene máquinas compatibles en la matriz";
          }

          const noPlanHTML = `
            <div class="no-planificado-item">
              <h4>${codigo} - ${descInfo.descripcion}</h4>
              <p><strong>Molde:</strong> ${descInfo.molde}</p>
              <p><strong>Motivo:</strong> ${motivo}</p>
            </div>
          `;
          noPlanificadosDiv.innerHTML += noPlanHTML;
        }
      }).catch(err => {
        console.warn(`Error obteniendo info para ${codigo}:`, err);
      });
    });
  }

  // ===================================================
  // PARTE DEL PLANIFICADOR - PROGRAMACIÓN DE INYECCIÓN
  // ===================================================

  // Manejo de filas dinámicas
  document.getElementById('agregarFilaPlanificador').addEventListener('click', () => {
    const tabla = document.getElementById('tablaInyeccionPlanificador');
    const newRow = tabla.tBodies[0].insertRow();

    // Generar ID único para relacionar fila y monitor
    const idRelacion = `monitor-${Date.now()}`;
    newRow.dataset.monitorId = idRelacion;

    newRow.innerHTML = `
      <td><input type="text" list="maquinas-list" class="maquina-input"></td>
      <td><input type="text" class="codigo-input"></td>
      <td><input type="number" step="1" class="tiempo-ciclo-input"></td>
      <td><input type="number" step="0.1" class="minutos-transcurridos-input" value="0" min="0"></td>
      <td><input type="number" class="cavidades-input" value="1" min="1"></td>
      <td><input type="number" class="cantidad-input"></td>
      <td><input type="number" value="100" min="1" max="100" class="eficiencia-input"></td>
      <td class="taurus-botonera">
        <div class="iniciar-btn-container">
          <button class="iniciar-fila iniciar-btn" title="Iniciar Simulación">START</button>
        </div>
        <div class="boton-paro-emergencia-container">
          <button class="pausar-fila boton-paro-emergencia stop" title="Pausar Simulación">STOP</button>
        </div>
        <div class="eliminar-fila-container">
          <button class="eliminar-fila" title="Eliminar Orden">×</button>
        </div>
        <div class="led-indicador-container">
          <div class="led-indicador" title="Simulación activa"></div>
        </div>
      </td>
    `;

    // Efecto visual de nueva fila
    newRow.style.backgroundColor = 'var(--taurus-light)';
    setTimeout(() => {
      newRow.style.transition = 'background-color 1s ease';
      newRow.style.backgroundColor = '';
    }, 10);

    // Guardar el ID en una lista o asociarlo al orden cuando se cree
    newRow.dataset.monitorId = idRelacion;
  });

  function actualizarEstadoMonitores() {
    const monitores = document.querySelectorAll('.monitor-item');
    document.getElementById('maquinasActivas').textContent = monitores.length;
  }

  // Eliminar filas
  // Modifica también la función que maneja los botones de inicio individual
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('iniciar-fila')) {
      const row = e.target.closest('tr');
      const monitorId = row.dataset.monitorId || `monitor-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
      row.dataset.monitorId = monitorId;

      const registro = {
        maquina: row.querySelector('.maquina-input')?.value.trim() || Math.floor(Math.random() * 100),
        codigo: row.querySelector('.codigo-input')?.value.trim() || 'COD-' + Date.now(),
        tiempo_ciclo: parseFloat(row.querySelector('.tiempo-ciclo-input')?.value) || 30,
        tiempo_transcurrido_min: parseFloat(row.querySelector('.minutos-transcurridos-input')?.value) || 0,
        cavidades: parseInt(row.querySelector('.cavidades-input')?.value) || 1,
        cantidad: parseInt(row.querySelector('.cantidad-input')?.value) || 1000,
        eficiencia: parseFloat(row.querySelector('.eficiencia-input')?.value) || 100,
        monitorId,
        __individual__: true
      };

      // Reiniciar LED
      const led = row.querySelector('.led-indicador');
      if (led) {
        led.className = 'led-indicador';
        led.removeAttribute('style');
        led.style.display = 'inline-block';
        led.style.backgroundColor = '#00ff99';
        led.style.boxShadow = '0 0 6px #00ff99, 0 0 12px rgba(0, 255, 153, 0.4)';
        led.style.animation = 'ledPulse 1.5s infinite';
      }
      const monitorExistente = document.getElementById(monitorId);
      if (monitorExistente) {
        monitorExistente.remove(); // 💡 elimina el monitor visual existente
      }

      // ⚠️ NUEVO: Enviar el registro al backend
      fetch('/planificador/registrar-produccion', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify([registro])  // Enviar como array
      })
      .then(res => res.ok ? res.json() : Promise.reject('Error de red'))
      .then(() => {
        iniciarMonitoreoPlanificador([registro]);
        mostrarNotificacion(`Simulación iniciada para MAQ ${registro.maquina}`, 'info');
      })
      .catch(err => {
        console.error('❌ Error al iniciar simulación individual:', err);
        mostrarNotificacion('Error al iniciar simulación individual', 'error');
      });
    }

    // Eliminar filas
    if (e.target.classList.contains('eliminar-fila')) {
      const row = e.target.closest('tr');
      const monitorId = row.dataset.monitorId;

      row.style.transition = 'opacity 0.3s ease';
      row.style.opacity = '0';

      const monitor = document.getElementById(monitorId);
      if (monitor) {
        monitor.style.transition = 'opacity 0.3s ease';
        monitor.style.opacity = '0';
        setTimeout(() => {
          monitor.remove();
          actualizarEstadoMonitores();
        }, 300);
      }

      setTimeout(() => {
        row.remove();
      }, 300);
    }
    
    // Pausar/reanudar simulación - Ahora fuera del bloque "eliminar-fila"
    // Manejo de pausa/reanudación mejorado
    if (e.target.classList.contains('pausar-fila')) {
      const row = e.target.closest('tr');
      const monitorId = row.dataset.monitorId;
      const monitor = document.getElementById(monitorId);

      if (monitor) {
        // Inicializar simulacionesActivas si no existe
        if (!window.simulacionesActivas) {
          window.simulacionesActivas = {};
        }
        
        // Inicializar la propiedad si no existe
        if (window.simulacionesActivas[monitorId] === undefined) {
          window.simulacionesActivas[monitorId] = { 
            pausado: false,
            animacionActiva: true,
            // Nuevas propiedades para control de tiempo exacto
            tiempoPausadoMs: 0,      // Acumulador de tiempo en pausa
            momentoPausa: null,      // Marca temporal cuando se pausó
            tiempoInicio: Date.now() // Base para cálculos de tiempo
          };
        }
        
        const simulacion = window.simulacionesActivas[monitorId];
        simulacion.pausado = !simulacion.pausado;

        e.target.textContent = simulacion.pausado ? 'GO' : 'STOP';
        e.target.title = simulacion.pausado ? 'Reanudar Simulación' : 'Pausar Simulación';
        
        // Gestión precisa del tiempo de pausa
        if (simulacion.pausado) {
          e.target.classList.add('go'); // Verde
          // Al pausar, guardamos el momento exacto
          simulacion.momentoPausa = Date.now();
        } else {
          e.target.classList.remove('go'); // Rojo
          // Al reanudar, calculamos el tiempo que estuvo pausado y lo acumulamos
          if (simulacion.momentoPausa) {
            const tiempoPausadoAhora = Date.now() - simulacion.momentoPausa;
            simulacion.tiempoPausadoMs += tiempoPausadoAhora;
            simulacion.momentoPausa = null;
            
            // IMPORTANTE: No actualizar inicioCicloActual aquí, lo haremos en la función de animación
          }
          
          // Reiniciar explícitamente la animación y las métricas
          if (simulacion.actualizarAnimacionFn) {
            requestAnimationFrame(simulacion.actualizarAnimacionFn);
          }
          
          if (simulacion.actualizarEstadoFn) {
            // Forzar una actualización inmediata del estado para sincronizar contadores
            simulacion.actualizarEstadoFn();
          }
        }
        
        monitor.dataset.pausado = simulacion.pausado.toString();

        // Actualizar el botón
        e.target.textContent = simulacion.pausado ? 'GO' : 'STOP';
        e.target.title = simulacion.pausado ? 'Reanudar Simulación' : 'Pausar Simulación';
        
        // LED en la fila de la tabla
        const ledTabla = row.querySelector('.led-indicador');
        
        // LEDs en la animación SVG
        const ledVerde = monitor.querySelector('#led-verde');
        const ledAmarillo = monitor.querySelector('#led-amarillo');
        
        if (simulacion.pausado) {
          // Estado pausado
          monitor.style.opacity = '0.7';
          
          // Cambiar LED de tabla a amarillo
          if (ledTabla) {
            ledTabla.style.backgroundColor = '#ffcc00';  // Amarillo
            ledTabla.style.boxShadow = '0 0 6px #ffcc00, 0 0 12px rgba(255, 204, 0, 0.4)';
            ledTabla.style.animation = 'none';
          }
          
          // Destacar LED amarillo en SVG
          if (ledAmarillo) {
            ledAmarillo.setAttribute('r', '4');  // Aumentar tamaño
            ledAmarillo.style.filter = 'brightness(1.5)';
          }
          if (ledVerde) ledVerde.style.opacity = '0.3';
        } else {
          // Reanudar simulación
          monitor.style.opacity = '1';
          
          // Restaurar LED de tabla a verde
          if (ledTabla) {
            ledTabla.style.backgroundColor = '#00ff99';  // Verde original
            ledTabla.style.boxShadow = '0 0 6px #00ff99, 0 0 12px rgba(0, 255, 153, 0.4)';
            ledTabla.style.animation = 'ledPulse 1.5s infinite';
          }
          
          // Restaurar LEDs en SVG
          if (ledAmarillo) {
            ledAmarillo.setAttribute('r', '3');  // Tamaño normal
            ledAmarillo.style.filter = 'none';
          }
          if (ledVerde) ledVerde.style.opacity = '1';
        }
      }
    }
  });



  // Calcular y enviar programación
  // Solución para reiniciar correctamente los LEDs cuando se inician simulaciones globales

  // Modifica la función que maneja el botón "Iniciar Simulación" global (calcularPlanificador)
  document.getElementById('calcularPlanificador').addEventListener('click', async () => {
    const registros = [];
    const tabla = document.getElementById('tablaInyeccionPlanificador');

    // 1. NUEVO: Primero, reiniciar todos los LEDs a su estado inicial
    const todasLasFilas = tabla.tBodies[0].rows;
    for (let row of todasLasFilas) {
      const led = row.querySelector('.led-indicador');
      if (led) {
        // Remover cualquier clase adicional y restablecer estilo
        led.className = 'led-indicador';
        led.removeAttribute('style');
        // Asegurar que esté visible y con el color verde correcto
        led.style.display = 'inline-block';
        led.style.backgroundColor = '#00ff99';
        led.style.boxShadow = '0 0 6px #00ff99, 0 0 12px rgba(0, 255, 153, 0.4)';
        led.style.animation = 'ledPulse 1.5s infinite';
      }
    }

    // 2. Continuamos con el código original
    for (let row of tabla.tBodies[0].rows) {
      const monitorId = row.dataset.monitorId || `monitor-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
      row.dataset.monitorId = monitorId;

      const registro = {
        maquina: row.querySelector('.maquina-input')?.value.trim() || Math.floor(Math.random() * 100),
        codigo: row.querySelector('.codigo-input')?.value.trim() || 'COD-' + Date.now(),
        tiempo_ciclo: parseFloat(row.querySelector('.tiempo-ciclo-input')?.value) || 30,
        tiempo_transcurrido_min: parseFloat(row.querySelector('.minutos-transcurridos-input')?.value) || 0,
        cavidades: parseInt(row.querySelector('.cavidades-input')?.value) || 1,
        cantidad: parseInt(row.querySelector('.cantidad-input')?.value) || 1000,
        eficiencia: parseFloat(row.querySelector('.eficiencia-input')?.value) || 100,
        monitorId
      };

      registros.push(registro);
    }

    // Efecto de procesamiento
    document.getElementById('calcularPlanificador').disabled = true;
    document.getElementById('calcularPlanificador').innerHTML = '<span class="spinner"></span> Procesando...';
    
    if (registros.length === 0) {
      mostrarNotificacion('Ingrese al menos un registro válido', 'error');
      document.getElementById('calcularPlanificador').disabled = false;
      document.getElementById('calcularPlanificador').innerHTML = 'Iniciar Simulación';
      return;
    }
    
    try {
      const response = await fetch('/planificador/registrar-produccion', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(registros)
      });
      
      const result = await response.json();
      
      if (response.ok) {
        // 3. MODIFICADO: Limpiar monitores existentes antes de iniciar nuevos
        const contenedor = document.getElementById('temporizadoresPlanificador');
        contenedor.innerHTML = ''; // Limpiar simulaciones anteriores
        
        iniciarMonitoreoPlanificador(registros);

        registros.forEach(registro => {
          const fila = [...document.querySelectorAll('tr')].find(row => row.dataset.monitorId === registro.monitorId);
          if (fila) {
            const led = fila.querySelector('.led-indicador');
            if (led) {
              // 4. MODIFICADO: Asegurar que el LED sea reiniciado completamente
              led.className = 'led-indicador';
              led.removeAttribute('style');
              led.style.display = 'inline-block';
            }
          }
        });

        mostrarNotificacion(`Simulación iniciada: ${registros.length} máquinas`, 'success');
        
        // Actualizar panel de estado
        let piezasTotales = 0;
        registros.forEach(reg => {
          piezasTotales += reg.cantidad;
        });
        
        document.getElementById('maquinasActivas').textContent = registros.length;
        document.getElementById('piezasTotales').textContent = piezasTotales.toLocaleString();
        
        // Calcular tiempo estimado (ejemplo simple)
        let maxTiempoTotal = 0;
        registros.forEach(reg => {
          const tiempoTotal = (reg.tiempo_ciclo * reg.cantidad) / (reg.cavidades * (reg.eficiencia/100));
          if (tiempoTotal > maxTiempoTotal) maxTiempoTotal = tiempoTotal;
        });
        
        const horas = Math.floor(maxTiempoTotal / 3600);
        const minutos = Math.floor((maxTiempoTotal % 3600) / 60);
        const segundos = Math.floor(maxTiempoTotal % 60);
        
        document.getElementById('tiempoEstimado').textContent = 
          `${horas.toString().padStart(2, '0')}:${minutos.toString().padStart(2, '0')}:${segundos.toString().padStart(2, '0')}`;
      } else {
        mostrarNotificacion('Error al iniciar la simulación', 'error');
      }
    } catch (error) {
      console.error('Error:', error);
      mostrarNotificacion('Error de conexión', 'error');
    } finally {
      document.getElementById('calcularPlanificador').disabled = false;
      document.getElementById('calcularPlanificador').innerHTML = 'Iniciar Simulación';
    }
  });

  // Función para mostrar notificaciones
  function mostrarNotificacion(mensaje, tipo = 'info') {
    const notificacion = document.createElement('div');
    notificacion.className = `taurus-notificacion ${tipo}`;
    notificacion.innerHTML = `
      <div class="taurus-notificacion-contenido">
        <span class="taurus-notificacion-mensaje">${mensaje}</span>
        <button class="taurus-notificacion-cerrar">×</button>
      </div>
    `;
    
    document.body.appendChild(notificacion);
    
    // Mostrar con animación
    setTimeout(() => {
      notificacion.style.transform = 'translateX(0)';
    }, 10);
    
    // Auto-cerrar después de 5 segundos
    setTimeout(() => {
      notificacion.style.transform = 'translateX(120%)';
      setTimeout(() => {
        notificacion.remove();
      }, 300);
    }, 5000);
    
    // Cerrar manualmente
    notificacion.querySelector('.taurus-notificacion-cerrar').addEventListener('click', () => {
      notificacion.style.transform = 'translateX(120%)';
      setTimeout(() => {
        notificacion.remove();
      }, 300);
    });
  }

  // Función placeholder para el monitoreo
  function iniciarMonitoreoPlanificador(registros) {
    console.log('Monitoreo iniciado:', registros);
    actualizarEstadoMonitores();
    // Aquí iría la lógica real de monitoreo
  }

  // Estilos adicionales para las notificaciones
  const notificacionesCSS = document.createElement('style');
  notificacionesCSS.textContent = `
    .taurus-notificacion {
      position: fixed;
      top: 20px;
      right: 20px;
      min-width: 300px;
      transform: translateX(120%);
      transition: transform 0.3s ease;
      z-index: 1000;
    }
    
    .taurus-notificacion-contenido {
      background-color: white;
      border-radius: 4px;
      box-shadow: 0 3px 10px rgba(0, 0, 0, 0.2);
      padding: 15px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    
    .taurus-notificacion.success .taurus-notificacion-contenido {
      border-left: 5px solid #28a745;
    }
    
    .taurus-notificacion.error .taurus-notificacion-contenido {
      border-left: 5px solid #dc3545;
    }
    
    .taurus-notificacion.info .taurus-notificacion-contenido {
      border-left: 5px solid var(--taurus-secondary);
    }
    
    .taurus-notificacion-cerrar {
      background: none;
      border: none;
      font-size: 18px;
      cursor: pointer;
      color: #777;
    }
    
    .spinner {
      display: inline-block;
      width: 12px;
      height: 12px;
      border: 2px solid rgba(255,255,255,0.3);
      border-radius: 50%;
      border-top-color: white;
      animation: spin 1s linear infinite;
      margin-right: 8px;
    }
    
    @keyframes spin {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
  `;
  document.head.appendChild(notificacionesCSS);

  // Nueva fórmula de cálculo con cavidades
  function calcularTiempoTotal(orden) {
    // Calcular cuántos ciclos necesitamos para producir el objetivo de piezas considerando la eficiencia
    const eficienciaDecimal = orden.eficiencia / 100;
    const piezasObjetivo = orden.cantidad;
    
    // Para alcanzar exactamente el objetivo de piezas buenas, necesitamos:
    // - Calcular cuántos intentos totales necesitamos (considerando la eficiencia)
    const intentosTotalesNecesarios = Math.ceil(piezasObjetivo / eficienciaDecimal);
    
    // - Calcular cuántos ciclos completos necesitamos (considerando las cavidades)
    const ciclosNecesarios = Math.ceil(intentosTotalesNecesarios / orden.cavidades);
    
    // - El tiempo total es el número de ciclos multiplicado por el tiempo de cada ciclo
    const tiempoTotalSegundos = ciclosNecesarios * orden.tiempo_ciclo;
    
    return tiempoTotalSegundos;
  }
  // Función de monitoreo adaptada
  function iniciarMonitoreoPlanificador(ordenes) {
    const contenedor = document.getElementById('temporizadoresPlanificador');
    if (!ordenes[0]?.__individual__) {
      contenedor.innerHTML = ''; // solo limpiar si es ejecución global
    }

    ordenes.forEach(orden => {
      if (orden.tiempo_ciclo > 0 && orden.cantidad > 0) {
        crearMonitorPlanificador(orden, contenedor);
      }
    });

    actualizarEstadoMonitores();

    const intervalCheck = setInterval(() => {
      const completadas = document.querySelectorAll('.produccion-completada').length;
      if (completadas === ordenes.length) {
        clearInterval(intervalCheck);
      }
    }, 1000);
  }


  function crearMonitorPlanificador(orden, contenedor) {
    const segundosTotal = Math.floor(calcularTiempoTotal(orden)); // Debes tener definida esta función
    const minutosTotal = segundosTotal / 60;
    const tiempoTranscurridoMs = (orden.tiempo_transcurrido_min || 0) * 60 * 1000;
    const tiempoInicio = Date.now() - tiempoTranscurridoMs;
    const tiempoFin = tiempoInicio + minutosTotal * 60 * 1000;
    if (!window.simulacionesActivas) {
      window.simulacionesActivas = {};
    }

    // Flag para controlar si la animación debe continuar
    let animacionActiva = true;
    // Variable para almacenar el timestamp del inicio del ciclo actual
    let inicioCicloActual = Date.now();
    // Variable para almacenar si la pestaña está activa
    let pestañaActiva = !document.hidden;

    let pausado = window.simulacionesActivas[orden.monitorId]?.pausado || false;

    // Almacenar estos valores en el objeto de simulación
    window.simulacionesActivas[orden.monitorId] = { 
      pausado, 
      animacionActiva, 
      // Sistema mejorado para manejo de pausas
      tiempoPausadoMs: 0,         // Tiempo total acumulado en pausa
      momentoPausa: null,         // Momento exacto de la última pausa
      tiempoInicio: tiempoInicio, // Referencia base de tiempo original
      tiempoFin: tiempoFin,       // Tiempo final esperado sin pausas
      actualizarAnimacionFn: null,// Referencia a la función de animación
      actualizarEstadoFn: null    // Referencia a la función de actualización de estado
    };

    const monitorItem = document.createElement('div');
    monitorItem.className = 'monitor-item';
    monitorItem.id = orden.monitorId; // 💡 este ID es clave para eliminarlo

    monitorItem.innerHTML = `
      <div class="monitor-info">
        <div class="encabezado-maquina">
          <span class="maquina">MAQ ${orden.maquina}</span>
          <div class="codigo-info">
              <span class="codigo-descripcion">
                ${orden.codigo}: <span class="descripcion">Cargando...</span>
              </span>
              <span class="molde">Molde: <span class="molde-nombre">Cargando...</span></span>
            <span class="info-cavidades">${orden.cavidades} cav.</span>
          </div>
        </div>
        <div class="progreso-container">
          <div class="progreso-bar"></div>
          <span class="progreso-text">0%</span>
        </div>
        <div class="contadores">
          <div class="tiempo-container">
            <span class="tiempo-restante">${formatearTiempo(segundosTotal)}</span>
            <span class="cantidad-total">${orden.cantidad} pz</span>
          </div>
          <div class="contador-piezas">
            <div class="pieza-buena-linea">
              <span class="simbolo-pieza">✓</span>
              <span class="piezas-buenas">0</span><span class="unidad-pz"> pz</span>
            </div>
            <div class="pieza-scrap-linea">
              <span class="simbolo-scrap">✗</span>
              <span class="piezas-scrap">0</span><span class="unidad-pz"> pz</span>
            </div>
            <div class="eficiencia-maquina">
              Efic: <span class="eficiencia-valor">${orden.eficiencia}%</span>
            </div>
            <div class="tiempo-ciclo-maquina">
              T.C: <span class="tiempo-ciclo-valor">${orden.tiempo_ciclo}s</span>
            </div>
          </div>
        </div>
      </div>
      <div class="mini-animacion">
        <svg width="100%" height="100" viewBox="0 0 200 100">
          <!-- Base de la máquina -->
          <rect x="6" y="85" width="185" height="10" fill="#1c2733"/>

          <!-- Banda de producción (más alta) -->
          <rect x="10" y="50" width="164.5" height="30" fill="#6c8a98" stroke="#2c3e50" stroke-width="1" rx="2"/>

          <!-- Cámara de inyección -->
          <rect x="112" y="55" width="61" height="17" fill="#5f7c8a" stroke="#2c3e50" stroke-width="0.5" rx="2"/>

          <!-- Rueda pequeña -->
          <rect x="99.8" y="61" width="12.5" height="5" fill="#bfdce6" rx="1"/>

          <!-- Material inyectado -->
          <rect class="material-inyectado" x="112.4" y="55.5" width="0" height="16" fill="#4CAF50" rx="2"/>

          <!-- Caja negra (contenedor de los LEDS) -->
          <rect x="12" y="36" width="40" height="32" fill="#1a2a3a" rx="1.5"/>

          <!-- Tolva -->
          <path d="M86,30 L90,42 L106,42 L110,30 Z" fill="#9ebbc6" stroke="#2c3e50" stroke-width="0.5"/>
          <rect x="93.3" y="42" width="10" height="8" fill="#9ebbc6" stroke="#2c3e50" stroke-width="0.5" rx="1"/>

          <!-- LEDs -->
          <circle id="led-verde" cx="22" cy="42" r="3" fill="#0f0"/>
          <circle id="led-amarillo" cx="32" cy="42" r="3" fill="#ff0"/>
          <circle id="led-rojo" cx="42" cy="42" r="3" fill="#f00"/>

          !-- Mejor implementación del botón de paro de emergencia -->
          <!-- Base amarilla con efecto neón -->
          <rect id="emergency-base" x="26" y="48" width="14" height="14" fill="#ffff00" stroke="#000" stroke-width="0.5" rx="2"/>
          <!-- Botón rojo con efecto neón -->
          <circle id="emergency-button" cx="33" cy="55" r="5.5" fill="#ff0000" stroke="#000" stroke-width="0.5"/>
          <!-- Texto STOP -->
          <text id="stop-text" x="33" y="57" text-anchor="middle" font-size="3.5" font-weight="bold" fill="white" font-family="Arial, sans-serif">STOP</text>

          <!-- Patitas entre banda y base -->
          <rect x="50" y="80" width="4" height="5" fill="#708c98"/>
          <rect x="135" y="80" width="4" height="5" fill="#708c98"/>

          <!-- Caja de piezas -->
          <rect x="175" y="45" width="18" height="38" fill="#a8bec5" stroke="#2c3e50" stroke-width="0.5" rx="1"/>
          <line x1="175" y1="65" x2="193" y2="65" stroke="#2c3e50" stroke-dasharray="2 1"/>

          <!-- Semicírculo conectado al lado derecho -->
          <path d="M193,51 A9,13 0 0 1 193,77" fill="#6c8a98" stroke="#2c3e50" stroke-width="0.5"/>

          <!-- Piezas animadas -->
          ${
            (() => {
              const cavidadesVisibles = Math.min(6, orden.cavidades);
              let columnas, filas;

              if (orden.cavidades === 4) {
                columnas = 2;
                filas = 2;
              } else if (cavidadesVisibles <= 3) {
                columnas = cavidadesVisibles;
                filas = 1;
              } else {
                columnas = 3;
                filas = Math.ceil(cavidadesVisibles / 3);
              }

              return Array.from({ length: cavidadesVisibles }, (_, i) => `
                <rect class="pieza"
                      x="${176.8 + (i % columnas) * 5}"
                      y="${52.5 + Math.floor(i / columnas) * 16}"
                      width="3.5" height="9"
                      fill="#fff"
                      stroke="#061018"
                      stroke-width="0.3"/>
              `).join('');
            })()
          }

          <!-- Texto -->
          <text x="76" y="65" font-size="10" text-anchor="middle" fill="white" class="estilo-texto">MAQ ${orden.maquina}</text>
          <text x="63.5" y="76" font-size="6.5" text-anchor="middle" fill="white" class="svg-descripcion estilo-texto">Cargando...</text>
        </svg>
      </div>
    `;
    contenedor.appendChild(monitorItem);

    // Fetch descripción
    fetch(`/obtener-descripcion/${encodeURIComponent(orden.codigo)}`)
      .then(response => response.json())
      .then(data => {
        const descripcionCompleta = data.descripcion || 'Sin descripción';
        const molde = data.molde || 'Sin molde';
        const descripcionCorta = descripcionCompleta.length > 35
          ? descripcionCompleta.slice(0, 32) + '...'
          : descripcionCompleta;
    
        monitorItem.querySelector('.descripcion').textContent = descripcionCompleta;
        const svgText = monitorItem.querySelector('.svg-descripcion');
        svgText.textContent = descripcionCorta;
        svgText.setAttribute('title', descripcionCompleta);
        const moldeSpan = monitorItem.querySelector('.molde-nombre');
        if (moldeSpan) {
          moldeSpan.textContent = molde;
        }
      })
      .catch(error => {
        console.error('Error obteniendo descripción:', error);
        monitorItem.querySelector('.descripcion').textContent = 'No disponible';
        monitorItem.querySelector('.svg-descripcion').textContent = 'No disponible';
      });
    
    // SECCIÓN MEJORADA: Animación de las cavidades sincronizada con ciclos exactos
    const material = monitorItem.querySelector('.material-inyectado');
    const piezas = monitorItem.querySelectorAll('.pieza');
    const duracionCiclo = orden.tiempo_ciclo * 1000; // Convertir a milisegundos
    const piezasVisibles = Math.min(6, orden.cavidades);
    
    // Eliminar la animación CSS y manejarla con JavaScript para control preciso
    material.style.animation = 'none';
    material.style.transition = 'width 0.3s linear';
    
    // CORRECCIÓN: Función mejorada para calcular tiempos de ciclos
    const calcularTiemposCiclos = () => {
      const tiemposCiclos = [];
      const numCiclos = Math.ceil(orden.cantidad / (orden.cavidades * (orden.eficiencia / 100)));
      const simulacion = window.simulacionesActivas[orden.monitorId];
      
      // CORRECCIÓN: Considerar el tiempo acumulado en pausa para todos los cálculos
      const tiempoPausa = simulacion?.tiempoPausadoMs || 0;
      const tiempoInicioEfectivo = tiempoInicio;
      
      for (let i = 1; i <= numCiclos; i++) {
        tiemposCiclos.push(tiempoInicioEfectivo + (i * duracionCiclo));
      }
      return tiemposCiclos;
    };
    
    // CORRECCIÓN: Función para obtener el tiempo efectivo considerando pausas
    const obtenerTiempoEfectivo = () => {
      const ahora = Date.now();
      const simulacion = window.simulacionesActivas[orden.monitorId];
      
      if (!simulacion) return ahora - tiempoInicio;
      
      // Tiempo total acumulado en pausas anteriores
      let tiempoPausadoTotal = simulacion.tiempoPausadoMs || 0;
      
      // Si está actualmente pausado, añadir el tiempo de la pausa actual
      if (simulacion.pausado && simulacion.momentoPausa) {
        tiempoPausadoTotal += (ahora - simulacion.momentoPausa);
      }
      
      // El tiempo efectivo es el tiempo real menos el tiempo pausado
      return (ahora - tiempoInicio) - tiempoPausadoTotal;
    };
    
    // NUEVA FUNCIÓN: Animación continua independiente que nunca se detiene
    const animacionContinua = function() {
      const simulacion = window.simulacionesActivas?.[orden.monitorId];
      
      // Esta función SIEMPRE continúa, independientemente del estado
      if (simulacion) {
        const ledAmarillo = monitorItem.querySelector('#led-amarillo');
        
        // Manejar la clase 'pausado' para el contenedor
        if (simulacion.pausado) {
          monitorItem.classList.add('pausado');
          // CAMBIO CLAVE: Solo añadir la clase, no verificar si ya la tiene
          ledAmarillo.classList.add('parpadeo-pausado');
        } else {
          monitorItem.classList.remove('pausado');
          // CAMBIO CLAVE: Solo remover la clase cuando no esté pausado
          ledAmarillo.classList.remove('parpadeo-pausado');
        }
      }
      
      // CRÍTICO: Siempre programar el siguiente frame
      requestAnimationFrame(animacionContinua);
    };
    
    // CORRECCIÓN: Función actualizar animación principal (solo para producción)
    const actualizarAnimacionProduccion = function() {
      const simulacion = window.simulacionesActivas?.[orden.monitorId];
      
      // Si está pausado o la simulación debe detenerse, no continuar con la animación de producción
      if (!simulacion?.animacionActiva || !pestañaActiva || simulacion.pausado) {
        return;
      }
      
      // CORRECCIÓN: Usar tiempo efectivo en lugar de tiempo real
      const tiempoEfectivo = obtenerTiempoEfectivo();
      
      // Tiempo transcurrido desde el inicio (ajustado por pausas)
      const tiempoTranscurrido = tiempoEfectivo;
      
      // Calcular en qué ciclo estamos actualmente (basado en tiempo efectivo)
      const cicloActual = Math.floor(tiempoTranscurrido / duracionCiclo);
      
      // Calcular el progreso dentro del ciclo actual (0 a 1)
      const progresoEnCiclo = (tiempoTranscurrido % duracionCiclo) / duracionCiclo;
      
      // Animar el material inyectado
      if (progresoEnCiclo < 0.5) {
        material.style.width = `${progresoEnCiclo * 2 * 61}px`;
      } else {
        material.style.width = `${(1 - (progresoEnCiclo - 0.5) * 2) * 61}px`;
      }
      
      // Actualizar cada pieza según el progreso del ciclo
      piezas.forEach((pieza, index) => {
        if (index < piezasVisibles) {
          const tiempoPorCavidad = duracionCiclo / piezasVisibles;
          const inicioAnimacionPieza = (tiempoPorCavidad * index) / duracionCiclo;
          const finAnimacionPieza = inicioAnimacionPieza + (tiempoPorCavidad / duracionCiclo);
          
          if (progresoEnCiclo >= inicioAnimacionPieza && progresoEnCiclo < finAnimacionPieza) {
            const progresoPieza = (progresoEnCiclo - inicioAnimacionPieza) / (finAnimacionPieza - inicioAnimacionPieza);
            const colorR = Math.round(255 - (progresoPieza * 180));
            const colorG = 255;
            const colorB = Math.round(255 - (progresoPieza * 200));
            pieza.style.fill = `rgb(${colorR}, ${colorG}, ${colorB})`;
          } else if (progresoEnCiclo >= finAnimacionPieza) {
            pieza.style.fill = '#4CAF50';
          } else {
            pieza.style.fill = '#fff';
          }
        }
      });
      
      // Programar el siguiente frame solo si la simulación sigue activa y no está pausada
      const estadoActualizado = window.simulacionesActivas?.[orden.monitorId];
      if (estadoActualizado?.animacionActiva && pestañaActiva && !estadoActualizado.pausado) {
        requestAnimationFrame(actualizarAnimacionProduccion);
      }
    };
    
    // Guardar referencia a las funciones para poder reanudar las animaciones
    window.simulacionesActivas[orden.monitorId].actualizarAnimacionFn = actualizarAnimacionProduccion;
    window.simulacionesActivas[orden.monitorId].animacionContinuaFn = animacionContinua;
    
    // INICIAR AMBAS ANIMACIONES
    // 1. Animación continua (nunca se detiene)
    requestAnimationFrame(animacionContinua);
    
    // 2. Animación de producción (se pausa cuando es necesario)
    if (!window.simulacionesActivas[orden.monitorId].pausado) {
      requestAnimationFrame(actualizarAnimacionProduccion);
    }
    
    // AGREGAR ESTILOS CSS MEJORADOS para animaciones continuas
    // MODIFICACIÓN: Función de pausa mejorada que solo cambia clases CSS
    window.pausarSimulacion = function(monitorId) {
      const simulacion = window.simulacionesActivas[monitorId];
      if (!simulacion) return false;
      
      // Marcar como pausado
      simulacion.pausado = true;
      simulacion.momentoPausa = Date.now();
      
      // CLAVE: Solo cambiar las clases CSS, las animaciones se manejan automáticamente
      const monitorElement = document.querySelector(`[data-monitor-id="${monitorId}"]`);
      if (monitorElement) {
        monitorElement.classList.add('pausado');
        const ledAmarillo = monitorElement.querySelector('#led-amarillo');
        if (ledAmarillo) {
          ledAmarillo.classList.add('parpadeo-pausado');
        }
      }
      
      return true;
    };

    // MODIFICACIÓN: Función de reanudación mejorada
    window.reanudarSimulacion = function(monitorId) {
      const simulacion = window.simulacionesActivas[monitorId];
      if (!simulacion) return false;
      
      // Calcular tiempo pausado
      if (simulacion.momentoPausa) {
        const tiempoPausadoActual = Date.now() - simulacion.momentoPausa;
        simulacion.tiempoPausadoMs = (simulacion.tiempoPausadoMs || 0) + tiempoPausadoActual;
        simulacion.momentoPausa = null;
      }
      
      // Marcar como no pausado
      simulacion.pausado = false;
      
      // CLAVE: Solo cambiar las clases CSS
      const monitorElement = document.querySelector(`[data-monitor-id="${monitorId}"]`);
      if (monitorElement) {
        monitorElement.classList.remove('pausado');
        const ledAmarillo = monitorElement.querySelector('#led-amarillo');
        if (ledAmarillo) {
          ledAmarillo.classList.remove('parpadeo-pausado');
        }
      }
      
      // Reanudar la animación de producción si corresponde
      if (simulacion.animacionActiva && pestañaActiva) {
        requestAnimationFrame(actualizarAnimacionProduccion);
      }
      
      return true;
    };

    // VERIFICACIÓN: Función para debugging - eliminar en producción
    window.verificarAnimaciones = function(monitorId) {
      const monitorElement = document.querySelector(`[data-monitor-id="${monitorId}"]`);
      if (monitorElement) {
        console.log('Estado del monitor:', {
          tieneClasePausado: monitorElement.classList.contains('pausado'),
          ledAmarillo: monitorElement.querySelector('#led-amarillo')?.classList.contains('parpadeo-pausado'),
          material: window.getComputedStyle(monitorElement.querySelector('.material-inyectado'))?.animation
        });
      }
    };
    
    // NUEVO: Listener de visibilidad mejorado
    const visibilityChangeHandler = function() {
      const antiguoEstado = pestañaActiva;
      pestañaActiva = !document.hidden;
      
      // Si la pestaña ahora está activa pero antes no estaba
      if (pestañaActiva && !antiguoEstado) {
        const simulacion = window.simulacionesActivas[orden.monitorId];
        
        // Reanudar la animación de producción solo si no está pausado
        if (simulacion && !simulacion.pausado && simulacion.animacionActiva) {
          requestAnimationFrame(actualizarAnimacionProduccion);
        }
        
        // Actualizar métricas inmediatamente si no está pausado
        if (simulacion && !simulacion.pausado && simulacion.actualizarEstadoFn) {
          simulacion.actualizarEstadoFn();
        }
      }
    };
    
    document.addEventListener('visibilitychange', visibilityChangeHandler);
    
    // Calcular valores iniciales para la producción
    const eficienciaDecimal = orden.eficiencia / 100;
    const piezasObjetivo = orden.cantidad;
    const intentosTotalesReales = Math.ceil(piezasObjetivo / eficienciaDecimal);
    const ciclosNecesarios = Math.ceil(intentosTotalesReales / orden.cavidades);
    const piezasPorCiclo = orden.cavidades;
    
    // CORRECCIÓN: Función para calcular métricas completamente revisada
    const calcularMetricasProduccion = () => {
      const ahora = Date.now();
      const simulacion = window.simulacionesActivas[orden.monitorId];
      
      // CORRECCIÓN: Usar función centralizada para obtener tiempo efectivo
      const tiempoEfectivo = obtenerTiempoEfectivo();
      
      // Tiempo total de la simulación
      const tiempoTotal = tiempoFin - tiempoInicio;
      
      // Porcentaje de progreso basado en tiempo efectivo
      const porcentaje = Math.min(100, (tiempoEfectivo / tiempoTotal) * 100);
      
      // Tiempo restante (considerando pausas)
      const tiempoPausadoTotal = simulacion?.tiempoPausadoMs || 0;
      const tiempoPausaActual = simulacion?.pausado && simulacion?.momentoPausa ? (ahora - simulacion.momentoPausa) : 0;
      const tiempoPausadoCompleto = tiempoPausadoTotal + tiempoPausaActual;
      const restanteMs = Math.max(0, tiempoTotal - tiempoEfectivo);
      const segundosRestantes = Math.ceil(restanteMs / 1000);
      
      // CORRECCIÓN: Calcular ciclos completados basados en tiempo efectivo
      const ciclosCompletados = Math.floor(tiempoEfectivo / duracionCiclo);
      
      if (ciclosCompletados === 0) {
        return {
          porcentaje,
          piezasBuenas: 0,
          piezasScrap: 0,
          ciclosCompletados: 0,
          completado: false,
          segundosRestantes
        };
      }
      
      // Cálculo preciso de piezas considerando la eficiencia
      const piezasBuenasTotal = Math.min(
        piezasObjetivo,
        Math.floor(ciclosCompletados * piezasPorCiclo * eficienciaDecimal)
      );
      
      const intentosTotales = ciclosCompletados * piezasPorCiclo;
      const piezasScrap = Math.floor(Math.max(0, intentosTotales - piezasBuenasTotal));
      
      return {
        porcentaje,
        piezasBuenas: piezasBuenasTotal,
        piezasScrap,
        ciclosCompletados,
        completado: tiempoEfectivo >= tiempoTotal,
        segundosRestantes
      };
    };
    
    // Variables para control de piezas y tracking de último estado
    let ultimaBuena = 0;
    let ultimaScrap = 0;
    let ultimaActualizacion = Date.now();
    
    // CORRECCIÓN: Función actualizar estado mejorada
    const actualizarEstado = () => {
      const ahora = Date.now();
      const metricas = calcularMetricasProduccion();
      
      // Guardar referencia a la función para poder actualizarla después de pausas
      window.simulacionesActivas[orden.monitorId].actualizarEstadoFn = actualizarEstado;
      
      // Actualizar elementos de la interfaz
      monitorItem.querySelector('.progreso-bar').style.width = `${metricas.porcentaje}%`;
      monitorItem.querySelector('.progreso-bar').style.minWidth = '2%';
      monitorItem.querySelector('.progreso-text').textContent = `${Math.round(metricas.porcentaje)}%`;
      monitorItem.querySelector('.tiempo-restante').textContent = formatearTiempo(metricas.segundosRestantes);
      monitorItem.querySelector('.cantidad-total').textContent = `${orden.cantidad} pz`;
      monitorItem.querySelector('.piezas-buenas').textContent = metricas.piezasBuenas;
      monitorItem.querySelector('.piezas-scrap').textContent = metricas.piezasScrap;
      
      // LED feedback mejorado
      const ledVerde = monitorItem.querySelector('#led-verde');
      const ledAmarillo = monitorItem.querySelector('#led-amarillo');
      const ledRojo = monitorItem.querySelector('#led-rojo');
      
      // CORRECCIÓN: Lógica mejorada para los LED
      const simulacion = window.simulacionesActivas[orden.monitorId];
      
      // Solo procesamos cambios si no está pausado
      if (!simulacion?.pausado) {
        // Verificar si han aumentado las piezas buenas desde la última actualización
        if (metricas.piezasBuenas > ultimaBuena) {
          // Remover clases de parpadeo previas
          ledVerde.classList.remove('parpadeo');
          // Aplicar nuevo parpadeo
          setTimeout(() => {
            ledVerde.classList.add('parpadeo');
            setTimeout(() => ledVerde.classList.remove('parpadeo'), 600);
          }, 10);
        }
        
        // Verificar si han aumentado las piezas de scrap desde la última actualización
        if (metricas.piezasScrap > ultimaScrap) {
          // Remover clases de parpadeo previas
          ledAmarillo.classList.remove('parpadeo');
          ledRojo.classList.remove('parpadeo');
          
          // Secuencia de parpadeo amarillo -> rojo
          setTimeout(() => {
            ledAmarillo.classList.add('parpadeo');
            setTimeout(() => {
              ledAmarillo.classList.remove('parpadeo');
              ledRojo.classList.add('parpadeo');
              setTimeout(() => ledRojo.classList.remove('parpadeo'), 600);
            }, 600);
          }, 10);
        }
      }
      
      ultimaBuena = metricas.piezasBuenas;
      ultimaScrap = metricas.piezasScrap;
      ultimaActualizacion = ahora;
      
      // Manejo del estado completado
      if (metricas.completado) {
        clearInterval(interval);
        monitorItem.classList.add('produccion-completada');
        actualizarEstadoMonitores();
        
        if (typeof actualizarEstadoPlanificador === 'function') {
          actualizarEstadoPlanificador(orden.maquina, 'Completada');
        }
        
        const finalIntentos = ciclosNecesarios * piezasPorCiclo;
        const finalScrap = Math.max(0, finalIntentos - orden.cantidad);
        monitorItem.querySelector('.piezas-buenas').textContent = orden.cantidad;
        monitorItem.querySelector('.piezas-scrap').textContent = finalScrap;
        
        // Detener la animación de producción
        window.simulacionesActivas[orden.monitorId].animacionActiva = false;
        material.style.width = '0';
        piezas.forEach(p => p.style.fill = '#fff');
        
        // Actualizar el LED de la tabla
        try {
          const fila = [...document.querySelectorAll('tr')].find(row => 
            row.dataset.monitorId === orden.monitorId
          );
          
          if (fila) {
            const led = fila.querySelector('.led-indicador');
            if (led) {
              led.className = 'led-indicador completado';
              led.setAttribute('style', 
                'display: inline-block !important; ' +
                'background-color: #00bfff !important; ' +
                'box-shadow: 0 0 6px #00bfff !important; ' +
                'animation: none !important;'
              );
            }
          }
        } catch (error) {
          console.error("Error al manipular el LED:", error);
        }
      }
    };
    
    // Ejecutar actualización inicial
    actualizarEstado();
    
    // Intervalo de actualización
    const interval = setInterval(() => {
      const simulacion = window.simulacionesActivas?.[orden.monitorId];
      if (!simulacion?.pausado) actualizarEstado();
    }, 500);
    
    // MODIFICAR las funciones de pausa para manejar correctamente las animaciones
    const pausaOriginal = window.pausarSimulacion;
    window.pausarSimulacion = function(monitorId) {
      const resultado = pausaOriginal ? pausaOriginal(monitorId) : true;
      
      // La animación continua ya está ejecutándose y manejará el estado de pausa
      // No necesitamos hacer nada más aquí
      
      return resultado;
    };
    
    const reanudarOriginal = window.reanudarSimulacion;
    window.reanudarSimulacion = function(monitorId) {
      const resultado = reanudarOriginal ? reanudarOriginal(monitorId) : true;
      
      // Reanudar la animación de producción si corresponde
      if (monitorId === orden.monitorId) {
        const simulacion = window.simulacionesActivas[monitorId];
        if (simulacion && simulacion.animacionActiva && pestañaActiva) {
          requestAnimationFrame(actualizarAnimacionProduccion);
        }
      }
      
      return resultado;
    };
    
    // Función de limpieza
    return function limpiar() {
      const simulacion = window.simulacionesActivas[orden.monitorId];
      if (simulacion) {
        simulacion.animacionActiva = false;
      }
      clearInterval(interval);
      document.removeEventListener('visibilitychange', visibilityChangeHandler);
    };
  }

  // Utilidad para formatear segundos a hh:mm:ss
  function formatearTiempo(segundos) {
    const horas = Math.floor(segundos / 3600);
    const minutos = Math.floor((segundos % 3600) / 60);
    const segs = Math.floor(segundos % 60);
    return `${horas.toString().padStart(2, '0')}:${minutos.toString().padStart(2, '0')}:${segs.toString().padStart(2, '0')}`;
  }

  // ===================================================
  // EVENTO GLOBAL: Manejo de scroll suave en enlaces de piezas
  // ===================================================
  document.addEventListener('click', function(e) {
    if (e.target.classList.contains('pieza-link')) {
      e.preventDefault();
      setActiveTab('scrap');
      const targetId = e.target.getAttribute('href');
      setTimeout(() => {
        const targetElement = document.querySelector(targetId);
        if (targetElement) {
          const yOffset = -100;
          const y = targetElement.getBoundingClientRect().top + window.pageYOffset + yOffset;
          window.scrollTo({
            top: y,
            behavior: 'smooth'
          });
        }
      }, 500);
    }
  });

});
// ===========================
// ASISTENTE INTELIGENTE (IA) - APPLE INTELLIGENCE STYLE
// ===========================
// === KA TEX – Cargar librería y autorender ===
if (!document.getElementById('katexLib')) {
  // CSS
  const katexCSS = document.createElement('link');
  katexCSS.rel = 'stylesheet';
  katexCSS.href = 'https://cdn.jsdelivr.net/npm/katex@0.17.0/dist/katex.min.css';
  document.head.appendChild(katexCSS);

  // JS principal
  const katexJS = document.createElement('script');
  katexJS.id = 'katexLib';
  katexJS.defer = true;
  katexJS.src = 'https://cdn.jsdelivr.net/npm/katex@0.17.0/dist/katex.min.js';
  document.head.appendChild(katexJS);

  // Plugin de autorender
  const autoRender = document.createElement('script');
  autoRender.defer = true;
  autoRender.src = 'https://cdn.jsdelivr.net/npm/katex@0.17.0/dist/contrib/auto-render.min.js';
  document.head.appendChild(autoRender);
}

// Crear el botón flotante y la ventana del asistente
if (!document.getElementById('asistenteBtn')) {
    const asistenteBtn = document.createElement('button');
  asistenteBtn.id = 'asistenteBtn';
  asistenteBtn.innerHTML = '<span class="ai-label">AI</span>';

  document.body.appendChild(asistenteBtn);
}
if (!document.getElementById('asistenteVentana')) {
    const asistenteVentana = document.createElement('div');
  asistenteVentana.id = 'asistenteVentana';
  asistenteVentana.innerHTML = `
    <div class="asistente-header">
      <span class="asistente-titulo">
        <i class="fas fa-brain" style="margin-right:8px;"></i>
        Atenea: AI Assistant
      </span>
      <button id="cerrarAsistente">×</button>
    </div>
    <div id="asistenteChat"></div>
    <div class="asistente-input-container">
      <input type="text" id="asistentePregunta" placeholder="Pregúntale a Atenea..." />
      <button id="asistenteEnviar"><i class="fas fa-arrow-up"></i></button>
    </div>
  `;
  document.body.appendChild(asistenteVentana);
}
// Variables para controlar las animaciones y estados
let isListening = false;
let isAnimating = false;
let isProcessing = false;
let glowInterval = null;


// Control de animación del botón
function iniciarAnimacionBoton(tipo = 'slow') {
    const duracion = tipo === 'fast' ? '4s' : '6s';
    const nombreAnimacion = tipo === 'fast' ? 'apple-glow-fast' : 'apple-glow-slow';
    asistenteBtn.style.animation = `${nombreAnimacion} ${duracion} ease-out infinite`;
}

function detenerAnimacionBoton() {
    asistenteBtn.style.animation = '';
}

// Control de animación de mensajes
function aplicarAnimacionMensaje(elemento, tipo = 'glow', duracion = 0.8) {
    if (tipo === 'glow') {
        elemento.style.animation = `apple-glow-slow ${duracion}s ease-out`;
        setTimeout(() => {
            elemento.style.animation = '';
        }, duracion * 1000);
    } else if (tipo === 'border') {
        elemento.style.animation = `borderAnimation ${duracion}s ease-in-out`;
    }
}
// Modificar las funciones en script.js

// Modificar abrirVentana (agregar reset de estado)
function abrirVentana() {
    if (isAnimating || asistenteVentana.classList.contains('visible')) return;
    isAnimating = true;
    isClosing = false; // Resetear estado de cierre

  asistenteVentana.style.display = 'flex';

  // Forzamos reflow para que la animación arranque
  asistenteVentana.offsetHeight;
  iniciarAnimacionBoton('slow');

  // Añadimos la clase que dispara slideIn
  asistenteVentana.classList.add('visible');

  // Cuando termine slideIn activamos el resplandor permanente
  const handleAnimEnd = (e) => {
    if (e.animationName === 'slideIn') {
      asistenteVentana.style.animation = 'apple-glow-slow 6s ease-out infinite';
      asistenteVentana.removeEventListener('animationend', handleAnimEnd);
      document.getElementById('asistentePregunta').focus();
      isAnimating = false;
    }
  };
  asistenteVentana.addEventListener('animationend', handleAnimEnd);
}


// Función para cambiar la animación según el estado
function actualizarAnimacionResplandor() {
    if (isProcessing) {
        // Animación rápida cuando está contestando
        asistenteVentana.style.animation = 'apple-glow-fast 4s ease-out infinite';
    } else {
        // Animación lenta cuando está inactivo
        asistenteVentana.style.animation = 'apple-glow-slow 6s ease-out infinite';
    }
}

function activarEfectosProcesamiento() {
    isProcessing = true;
    document.body.classList.add('processing');
    asistenteBtn.classList.add('active');
    asistenteVentana.classList.add('active');
    actualizarAnimacionResplandor(); // Actualizar animación
    iniciarAnimacionBoton('fast'); // Animación rápida al procesar
}

function desactivarEfectosProcesamiento() {
    isProcessing = false;
    document.body.classList.remove('processing');
    asistenteBtn.classList.remove('active');
    asistenteVentana.classList.remove('active');
    actualizarAnimacionResplandor(); // Actualizar animación
    iniciarAnimacionBoton('slow'); // Volver a animación lenta
}

// Variables globales (agregar al inicio)
let closingTimeout = null;
let isClosing = false;

// Modificar la función cerrarVentana
function cerrarVentana() {
    if (isAnimating || isClosing) return;
    isAnimating = true;
    isClosing = true;

    detenerAnimacionBoton();
    if (isProcessing) desactivarEfectosProcesamiento();

    asistenteVentana.style.animation = 
        'slideOut 0.4s cubic-bezier(0.55, 0.06, 0.68, 0.19) forwards';
    asistenteVentana.classList.remove('visible');

    // 1. Configurar timeout de respaldo
    closingTimeout = setTimeout(() => {
        completarCierre();
    }, 500); // 500ms > duración animación (400ms)

    // 2. Handler para fin de animación
    const handleAnimEnd = () => {
        if (closingTimeout) {
            clearTimeout(closingTimeout);
            closingTimeout = null;
        }
        completarCierre();
    };
    
    asistenteVentana.addEventListener('animationend', handleAnimEnd);
    currentAnimEndHandler = handleAnimEnd;
}

// Modificar completarCierre
function completarCierre() {
    if (currentAnimEndHandler) {
        asistenteVentana.removeEventListener('animationend', currentAnimEndHandler);
        currentAnimEndHandler = null;
    }
    
    if (closingTimeout) {
        clearTimeout(closingTimeout);
        closingTimeout = null;
    }
    
    asistenteVentana.style.display = 'none';
    asistenteVentana.style.animation = '';
    isAnimating = false;
    isClosing = false;
}

// Reemplazar el event listener existente por este código:
const btn = document.getElementById('asistenteBtn');
btn.onclick = null; // Eliminar cualquier listener previo
btn.addEventListener('click', (e) => {
    e.stopPropagation();
    crearEfectoClick(e);
    
    if (asistenteVentana.classList.contains('visible')) {
        cerrarVentana();
    } else {
        // Agregar esta verificación para evitar apertura múltiple
        if (!isAnimating && window.getComputedStyle(asistenteVentana).display === 'none') {
            abrirVentana();
        }
    }
});

// Crear efecto de clic con ondas
function crearEfectoClick(event) {
  const ripple = document.createElement('div');
  const rect = asistenteBtn.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  
  ripple.style.cssText = `
    position: absolute;
    top: 50%;
    left: 50%;
    width: ${size}px;
    height: ${size}px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(0, 122, 255, 0.3) 0%, transparent 70%);
    transform: translate(-50%, -50%) scale(0);
    animation: ripple-effect 0.6s ease-out forwards;
    pointer-events: none;
  `;
  
  asistenteBtn.appendChild(ripple);
  
  setTimeout(() => ripple.remove(), 600);
}

// Cerrar al hacer clic en el botón de cerrar
document.getElementById('cerrarAsistente').addEventListener('click', (e) => {
  e.stopPropagation();
  
  // Efecto de clic en botón cerrar
  const btn = e.target;
  btn.style.transform = 'scale(0.9)';
  setTimeout(() => {
    btn.style.transform = '';
  }, 150);
  
  cerrarVentana();
});

// Cerrar al hacer clic fuera
document.addEventListener('click', (e) => {
  if (!asistenteVentana.contains(e.target) && !asistenteBtn.contains(e.target)) {
    cerrarVentana();
  }
});

// Función para agregar mensajes con efectos Apple Intelligence
function agregarMensaje(origen, texto, isTyping = false) {
  const chat = document.getElementById('asistenteChat');
  const msg = document.createElement('div');
  msg.className = `mensaje ${origen}${isTyping ? ' typing' : ''}`;
  
  if (isTyping) {
    msg.innerHTML = `<p>Procesando<span class="dots">...</span></p>`;
    
    // Agregar efecto de partículas durante el typing
    crearParticulasTyping(msg);
  } else {
    msg.innerHTML = `<div>${marked.parse(texto)}</div>`;
  }
  // Después de msg.innerHTML = `<div>${marked.parse(texto)}</div>`;
  if (window.renderMathInElement) {
    renderMathInElement(msg, {
      delimiters: [
        {left: "$$", right: "$$",  display: true},
        {left: "$",  right: "$",   display: false},
        {left: "\\[", right: "\\]", display: true},
        {left: "\\(", right: "\\)", display: false}
      ],
      throwOnError: false   // Evita que se rompa si hay un typo
    });
  }
  // Efecto de aparición con resplandor
  msg.style.opacity = '0';
  msg.style.transform = 'translateY(20px) scale(0.9)';
  
  chat.appendChild(msg);
  
  // Animación de entrada
  requestAnimationFrame(() => {
    msg.style.transition = 'all 0.6s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
    msg.style.opacity = '1';
    msg.style.transform = 'translateY(0) scale(1)';
    
    // Efecto de resplandor temporal para mensajes del asistente
    if (origen === 'asistente' && !isTyping) {
        setTimeout(() => {
            aplicarAnimacionMensaje(msg, 'glow', 0.8); // Animación configurable
        }, 200);
    }
  });
  
  chat.scrollTop = chat.scrollHeight;
  return msg;
}

// Crear partículas durante el typing
function crearParticulasTyping(elemento) {
  const particulas = document.createElement('div');
  particulas.className = 'typing-particles';
  particulas.style.cssText = `
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    pointer-events: none;
    overflow: hidden;
  `;
  
  elemento.appendChild(particulas);
  
  // Crear múltiples partículas
  for (let i = 0; i < 3; i++) {
    setTimeout(() => {
      crearParticulaIndividual(particulas);
    }, i * 200);
  }
}
// Función para simular escritura del asistente con efectos Apple
function simularEscritura(elemento, texto) {
    return new Promise((resolve) => {
        elemento.classList.remove('typing');
        const particulas = elemento.querySelector('.typing-particles');
        if (particulas) particulas.remove();
        
        const p = elemento.querySelector('p');
        const parsed = marked.parse(texto);
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = parsed;
        const finalText = tempDiv.innerText;
        
        p.textContent = '';
        
        // 1. ACTIVAR RESPLANDOR CONTINUO (infinito)
        elemento.style.animation = 'apple-glow-slow 6s ease-out infinite';
        
        const cursor = document.createElement('span');
        cursor.textContent = '|';
        cursor.style.cssText = `
            color: #007AFF;
            animation: cursor-blink 1s infinite;
            font-weight: normal;
        `;
        p.appendChild(cursor);
        
        const escribir = () => {
            if (i < finalText.length) {
                const char = finalText.charAt(i);
                const textNode = document.createTextNode(char);
                p.insertBefore(textNode, cursor);
                i++;
                
                const delay = ['.', ',', '!', '?'].includes(char) ? 
                    20 + Math.random() * 20 : 
                    4 + Math.random() * 8;
                    
                setTimeout(escribir, delay);
            } else {
                cursor.remove();
                p.innerHTML = parsed;
                
                // 3. DESACTIVAR RESPLANDOR CONTINUO Y APLICAR EFECTO FINAL
                elemento.style.animation = ''; // Eliminar glow infinito
                aplicarAnimacionMensaje(elemento, 'glow', 0.8); // Efecto breve final
                
                resolve();
            }
        };
        
        let i = 0;
        escribir();
    });
}

// Enviar pregunta con efectos Apple Intelligence
async function enviarPregunta() {
  const input = document.getElementById('asistentePregunta');
  const pregunta = input.value.trim();
  if (!pregunta) return;
  
  // Efecto en el input al enviar
  input.style.transform = 'scale(0.98)';
  setTimeout(() => {
    input.style.transform = '';
  }, 100);
  
  // Agregar mensaje del usuario con efecto
  agregarMensaje('usuario', pregunta);
  input.value = '';

  // Activar efectos de procesamiento
  activarEfectosProcesamiento();

  // Agregar mensaje de "escribiendo" del asistente
  const mensajeAsistente = agregarMensaje('asistente', '', true);

  try {
    activarEfectosProcesamiento(); // Esto activará la animación rápida
    const res = await fetch('/asistente', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pregunta })
    });
    
    if (!res.ok) throw new Error('Error al contactar el asistente');
    
    const data = await res.json();
    
    // Simular escritura de la respuesta
    await simularEscritura(mensajeAsistente, data.respuesta);
    
  } catch (err) {
    await simularEscritura(mensajeAsistente, 'Lo siento, hubo un error al procesar tu solicitud. Por favor, inténtalo nuevamente.');
    console.error(err);
  } finally {
    // Desactivar efectos de procesamiento
    setTimeout(() => {
      desactivarEfectosProcesamiento();
    }, 500);
  }
}

// Event listeners para enviar mensajes
document.getElementById('asistenteEnviar').addEventListener('click', (e) => {
  // Efecto de clic en botón enviar
  const btn = e.target.closest('#asistenteEnviar');
  btn.style.transform = 'scale(0.95)';
  setTimeout(() => {
    btn.style.transform = '';
  }, 150);
  
  enviarPregunta();
});

document.getElementById('asistentePregunta').addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    // Efecto al presionar Enter
    e.target.style.boxShadow = '0 0 30px rgba(0, 122, 255, 0.6)';
    setTimeout(() => {
      e.target.style.boxShadow = '';
    }, 200);
    
    enviarPregunta();
  }
});

// Efecto de foco mejorado en el input
document.getElementById('asistentePregunta').addEventListener('focus', (e) => {
  e.target.style.transform = 'scale(1.02)';
  e.target.style.boxShadow = '0 0 30px rgba(0, 122, 255, 0.3)';
});

document.getElementById('asistentePregunta').addEventListener('blur', (e) => {
  e.target.style.transform = '';
  e.target.style.boxShadow = '';
});

// Agregar animaciones CSS dinámicamente
const style = document.createElement('style');
style.textContent = `
  @keyframes ripple-effect {
    0% {
      transform: translate(-50%, -50%) scale(0);
      opacity: 0.8;
    }
    100% {
      transform: translate(-50%, -50%) scale(2);
      opacity: 0;
    }
  }
  
  @keyframes cursor-blink {
    0%, 50% { opacity: 1; }
    51%, 100% { opacity: 0; }
  }
  
  @keyframes float-particle {
    0%, 100% {
      transform: translateY(0px) scale(1);
      opacity: 0.3;
    }
    50% {
      transform: translateY(-10px) scale(1.2);
      opacity: 0.8;
    }
  }
  
  .dots {
    animation: typing-dots 1.5s infinite;
  }
  
  @keyframes typing-dots {
    0%, 60% { 
      opacity: 0.4; 
    }
    30% { 
      opacity: 1; 
    }
  }
  
  /* Efectos adicionales para hover */
  .mensaje:hover {
    transform: translateY(-2px) !important;
    transition: transform 0.3s cubic-bezier(0.25, 0.46, 0.45, 0.94) !important;
  }
  
  .mensaje.usuario:hover {
    box-shadow: 0 8px 25px rgba(0, 122, 255, 0.3) !important;
  }
  
  .mensaje.asistente:hover {
    box-shadow: 0 8px 25px rgba(88, 86, 214, 0.3) !important;
  }
`;
document.head.appendChild(style);

// Mensaje de bienvenida inicial con efectos especiales
setTimeout(() => {
    if (document.getElementById('asistenteChat').children.length === 0) {
        const mensajeBienvenida = agregarMensaje('asistente', '¡Hola! Soy **Atenea**. Tu asistente de Inteligencia Artificial de Taurus. \n\n¿En qué puedo asistirte hoy?');
        
        // Aplicar animación especial controlable
        setTimeout(() => {
        }, 0);
    }
}, 100);