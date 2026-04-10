import sqlite3
import pandas as pd
import numpy as np
import os

def generar_detalle_scrap_desde_junio():
    conn = sqlite3.connect('produccion.db')
    df = pd.read_sql_query("SELECT * FROM produccion", conn)
    conn.close()

    # 1) FECHA y filtro desde 1-ene-2025
    df['FECHA'] = pd.to_datetime(df['FECHA'], dayfirst=False, errors='coerce')
    df = df[df['FECHA'] >= pd.Timestamp('2025-01-02')]

    # 2) Campos numéricos
    df['OK']  = pd.to_numeric(df['OK'],  errors='coerce').fillna(0)
    df['NOK'] = pd.to_numeric(df['NOK'], errors='coerce').fillna(0)
    df['EFICIENCIA OPERADOR'] = pd.to_numeric(df.get('EFICIENCIA OPERADOR', 0), errors='coerce').fillna(0)
    # Normaliza a 0–1 si viniera en 0–100
    df['EFICIENCIA OPERADOR'] = np.where(
        df['EFICIENCIA OPERADOR'] > 1.0,
        df['EFICIENCIA OPERADOR'] / 100.0,
        df['EFICIENCIA OPERADOR']
    )

    # 3) Normalizar código operador
    df['CTRL'] = df['N CTRL'].astype(str).str.strip().str.replace(r'\.0$', '', regex=True).fillna('SIN_CODIGO')

    # 4) Cálculos de SCRAP
    df['TOTAL_PIEZAS'] = df['OK'] + df['NOK']

    # 4-a) Scrap general
    df['SCRAP_NUM'] = (df['NOK'] / df['TOTAL_PIEZAS']).replace([float('inf'), -float('inf')], 0)*100
    df['SCRAP_NUM'] = df['SCRAP_NUM'].round(2)
    df['SCRAP (%) GENERAL'] = df['SCRAP_NUM'].map(lambda x: f"{x:.2f}%")

    # 4-b) Scrap operador (Mal retrabajo J + Rayadas golpe L)
    df['DEFECTOS_OPERADOR'] = (
        pd.to_numeric(df.get('Mal retrabajo J', 0), errors='coerce').fillna(0) +
        pd.to_numeric(df.get('Rayadas golpe L', 0), errors='coerce').fillna(0)
    )
    df['SCRAP_OPERADOR_NUM'] = (df['DEFECTOS_OPERADOR'] / df['TOTAL_PIEZAS']).replace([float('inf'), -float('inf')], 0)*100
    df['SCRAP_OPERADOR_NUM'] = df['SCRAP_OPERADOR_NUM'].round(2)
    df['SCRAP OPERADOR (%)'] = df['SCRAP_OPERADOR_NUM'].map(lambda x: f"{x:.2f}%")

    # 5) Eficiencia operador en %
    df['EFICIENCIA OPERADOR (%)'] = df['EFICIENCIA OPERADOR'].map(lambda x: f"{x*100:.2f}%")

    # 5.1) WEEK
    if 'WEEK' not in df.columns:
        df['WEEK'] = df['FECHA'].dt.isocalendar().week.astype(int)
    else:
        df['WEEK'] = pd.to_numeric(df['WEEK'], errors='coerce').fillna(0).astype(int)

    # ---------- CORREGIDO: Ponderaciones SIN desalineación ----------
    # PONDERACION SCRAP (0–40) con tabla lineal: MAX(0, 40 - (SCRAP_FRAC * 2000))
    scrap_frac_operador = (df['SCRAP_OPERADOR_NUM'] / 100.0).fillna(0).to_numpy()
    ponderacion_scrap_num = np.maximum(0.0, 40.0 - (scrap_frac_operador * 2000.0))
    ponderacion_scrap_num = np.round(ponderacion_scrap_num, 2)

    # PONDERACION EFICIENCIA (0–40): >=80% -> 40; abajo -> (ef/0.80)*40
    eficiencia_pct = (df['EFICIENCIA OPERADOR'] * 100.0).fillna(0).to_numpy()
    ponderacion_efi_num = np.where(
        eficiencia_pct >= 80.0,
        40.0,
        np.maximum(0.0, (eficiencia_pct / 80.0) * 40.0)
    )
    ponderacion_efi_num = np.round(ponderacion_efi_num, 2)

    # Formateo: 40 -> "40%"; demás con 2 decimales
    def fmt_pct_40(v):
        return "40%" if np.isclose(v, 40.0) else f"{v:.2f}%"

    # Asignación alineada por posición (no por índice)
    df['PONDERACION SCRAP'] = [fmt_pct_40(v) for v in ponderacion_scrap_num]
    df['PONDERACION EFICIENCIA'] = [fmt_pct_40(v) for v in ponderacion_efi_num]
    # ---------- FIN CORRECCIÓN ----------

    # 6) Completar columnas opcionales
    for col in ['NOMBRE COMPLETO', 'CAT', 'SEMI 0 / AUTO 1']:
        if col not in df.columns:
            df[col] = ''

    # 7) DataFrame final (WEEK primero)
    salida = pd.DataFrame({
        'WEEK'                     : df['WEEK'],
        'FECHA'                    : df['FECHA'].dt.date,
        'CTRL'                     : df['CTRL'],
        'NOMBRE COMPLETO'          : df['NOMBRE COMPLETO'],
        'MOLDE'                    : df['MOLDE'],
        'CATEGORIA'                : df['CAT'],
        'MODO MAQUINA'             : df['SEMI 0 / AUTO 1'],
        'DEFECTOS'                 : df['NOK'],
        'TOTAL DE PIEZAS OK'       : df['OK'],
        'SCRAP (%) GENERAL'        : df['SCRAP (%) GENERAL'],
        'SCRAP OPERADOR (%)'       : df['SCRAP OPERADOR (%)'],
        'PONDERACION SCRAP'        : df['PONDERACION SCRAP'],
        'EFICIENCIA OPERADOR (%)'  : df['EFICIENCIA OPERADOR (%)'],
        'PONDERACION EFICIENCIA'   : df['PONDERACION EFICIENCIA']
    })

    # 8) Ordenar por fecha asc
    salida = salida.sort_values('FECHA').reset_index(drop=True)

    # 9) Exportar
    carpeta = '/Users/noepaulalarcon/Documents/ESTN/Taurus Producción/Resumen_Scrap'
    os.makedirs(carpeta, exist_ok=True)
    ruta = os.path.join(carpeta, 'Detalle_Scrap_Junio_en_adelante.xlsx')
    salida.to_excel(ruta, index=False)

    print(f'Archivo generado: {ruta}')
    print(f'Registros exportados: {len(salida)}')
    print(f'Rango de fechas exportadas: {salida.FECHA.min()} → {salida.FECHA.max()}')

# Ejecutar
generar_detalle_scrap_desde_junio()
