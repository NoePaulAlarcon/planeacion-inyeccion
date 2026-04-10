from dotenv import load_dotenv
load_dotenv()
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect, Query, Body
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel
from typing import List, Dict, Optional
import pandas as pd
import sqlite3
import plotly.express as px
import pulp
import numpy as np
import math
from datetime import datetime, timedelta
import asyncio
import json
from functools import lru_cache
from datetime import datetime
from apscheduler.schedulers.background import BackgroundScheduler
import contextlib
from fastapi import Depends
from fastapi import HTTPException, status
from collections import defaultdict
from fastapi import HTTPException, Body   #  ⬅️ 1)  añade Body


app = FastAPI()


# Montar la carpeta "static" para archivos estáticos (JS, CSS, etc.)
app.mount("/static", StaticFiles(directory="static"), name="static")

# Configurar la carpeta "templates" para renderizar HTML
templates = Jinja2Templates(directory="templates")



# Configuración de CORS
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configurar el scheduler para tareas en segundo plano
scheduler = BackgroundScheduler(daemon=True)
scheduler.start()

# Función de conexión a la base de datos

DATABASE_URL = "produccion.db"

@contextlib.contextmanager
def get_db():
    conn = sqlite3.connect(DATABASE_URL)
    conn.row_factory = sqlite3.Row  # Para acceder a las columnas por nombre
    try:
        yield conn
    finally:
        conn.close()

############################################
# Función auxiliar: replace_nan
############################################
def replace_nan(obj):
    """
    Recorre recursivamente la estructura y reemplaza NaN por None.
    """
    if isinstance(obj, float):
        if math.isnan(obj):
            return None
        return obj
    elif isinstance(obj, dict):
        return {k: replace_nan(v) for k, v in obj.items()}
    elif isinstance(obj, list):
        return [replace_nan(item) for item in obj]
    else:
        return obj
############################################
# Endpoint de Análisis de Scrap
############################################

# Umbrales mínimos para consideraciones estadísticas
MIN_OPERATOR_RECORDS = 5     # Mínimo de veces trabajadas para un operador
MIN_TURN_RECORDS = 10        # Mínimo de registros por turno
MIN_TC_RECORDS = 10          # Mínimo de registros por TC REAL

# Modelo Pydantic para el análisis de scrap
class AnalisisRequest(BaseModel):
    codigos: List[str]

def obtener_datos_y_analisis(codigos_pieza: List[str]) -> dict:
    """
    Obtiene los datos de la base de datos para los códigos indicados y realiza el análisis de scrap.
    Se consulta toda la tabla de una vez y luego se filtra por cada pieza.
    """
    resultados = {}

    with sqlite3.connect('produccion.db') as conn:
        placeholders = ",".join("?" for _ in codigos_pieza)
        query = f"SELECT * FROM produccion WHERE CODIGO IN ({placeholders})"
        df_total = pd.read_sql_query(query, conn, params=codigos_pieza)

    # Verificar qué códigos no se encontraron
    codigos_encontrados = df_total['CODIGO'].unique()
    codigos_no_encontrados = [c for c in codigos_pieza if c not in codigos_encontrados]

    def agrupar_scrap(df, group_cols, count_col, count_alias, min_registros=None):
        agrupado = df.groupby(group_cols).agg(
            Piezas_NOK=('NOK', 'sum'),
            Piezas_Totales=('Tamaño_Producción', 'sum'),
            **{count_alias: (count_col, 'count')}
        ).reset_index()
        agrupado['Porcentaje_Scrap'] = (
            agrupado['Piezas_NOK'] / agrupado['Piezas_Totales'].replace(0, np.nan)
        ) * 100
        agrupado['Porcentaje_Scrap'] = agrupado['Porcentaje_Scrap'].replace([np.inf, -np.inf], np.nan)

        if min_registros is not None:
            filtrado = agrupado[agrupado[count_alias] >= min_registros]
            return agrupado, filtrado
        return agrupado

    for codigo_pieza in codigos_pieza:
        df = df_total[df_total["CODIGO"] == codigo_pieza].copy()
        if df.empty:
            continue

        descripcion = (df['DESCRIPCIÓN'].iloc[0]
                    if not df['DESCRIPCIÓN'].isnull().all()
                    else "Descripción no disponible")

        molde = (df['MOLDE'].iloc[0]
                if 'MOLDE' in df.columns and not df['MOLDE'].isnull().all()
                else "Molde no disponible")

        df['FECHA'] = pd.to_datetime(df['FECHA'], errors='coerce')
        df['Tamaño_Producción'] = df['OK'] + df['NOK']
        df['X'] = pd.to_numeric(df['X'], errors='coerce').fillna(0).astype(int)
        df['TC REAL'] = pd.to_numeric(df['TC REAL'], errors='coerce')
        df['N CTRL'] = df['N CTRL'].astype(str)

        # Scrap Global por Máquina
        scrap_maquina = agrupar_scrap(df, ['MAQ'], 'MAQ', 'Registros')
        if not scrap_maquina.empty:
            mejor_maquina = scrap_maquina.loc[scrap_maquina['Porcentaje_Scrap'].idxmin()]
        else:
            mejor_maquina = pd.Series(dtype='object')

        # Scrap por Turno
        scrap_turno, scrap_turno_filtrado = agrupar_scrap(df, ['MAQ', 'X'], 'X', 'Veces_Producidas', MIN_TURN_RECORDS)
        if not scrap_turno_filtrado.empty:
            mejores_turnos = scrap_turno_filtrado.loc[scrap_turno_filtrado.groupby('MAQ')['Porcentaje_Scrap'].idxmin()]
        else:
            mejores_turnos = pd.DataFrame()

        # Scrap por Operador
        scrap_operador, scrap_operador_filtrado = agrupar_scrap(df, ['N CTRL'], 'N CTRL', 'Veces_Trabajadas', MIN_OPERATOR_RECORDS)
        if not scrap_operador_filtrado.empty:
            top3_operadores = scrap_operador_filtrado.sort_values(by='Porcentaje_Scrap').head(3)
            mejor_operador = scrap_operador_filtrado.loc[scrap_operador_filtrado['Porcentaje_Scrap'].idxmin()]
        else:
            top3_operadores = pd.DataFrame()
            mejor_operador = pd.Series(dtype='object')

        # Scrap por Tiempo Ciclo (TC REAL)
        scrap_tc, scrap_tc_filtrado = agrupar_scrap(df, ['MAQ', 'TC REAL'], 'TC REAL', 'Registros', MIN_TC_RECORDS)
        if not scrap_tc_filtrado.empty:
            mejor_tc = scrap_tc_filtrado.loc[scrap_tc_filtrado.groupby('MAQ')['Porcentaje_Scrap'].idxmin()]
        else:
            mejor_tc = pd.DataFrame()

        resultados[codigo_pieza] = {
            'descripcion': descripcion,
            'molde': molde,
            'scrap_maquina': scrap_maquina.to_dict('records'),
            'mejor_maquina': mejor_maquina.to_dict() if not mejor_maquina.empty else {},
            'scrap_turno': scrap_turno.to_dict('records'),
            'mejores_turnos': mejores_turnos.to_dict('records') if not mejores_turnos.empty else [],
            'scrap_operador': scrap_operador.to_dict('records'),
            'top3_operadores': top3_operadores.to_dict('records') if not top3_operadores.empty else [],
            'mejor_operador': mejor_operador.to_dict() if not mejor_operador.empty else {},
            'scrap_tc': scrap_tc.to_dict('records'),
            'mejor_tc': mejor_tc.to_dict('records') if not mejor_tc.empty else [],
        }

    # Agregar advertencias al resultado final si hay códigos no encontrados
    if codigos_no_encontrados:
        resultados['warnings'] = {
            'titulo': ' Piezas no encontradas ⚠️',
            'mensaje': 'Las siguientes piezas no tienen registros históricos:',
            'piezas': codigos_no_encontrados
        }

    return resultados

@app.post("/analisis")
def analisis(request: AnalisisRequest):
    codigos_pieza = [codigo.strip().upper() for codigo in request.codigos if codigo.strip()]
    if not codigos_pieza:
        raise HTTPException(status_code=400, detail="No se proporcionaron códigos.")
    datos = obtener_datos_y_analisis(codigos_pieza)

    # Extraer las advertencias y separar los datos de las piezas
    warnings = datos.pop('warnings', None)
    piezas_data = datos  # Ahora 'datos' contiene únicamente la información de las piezas encontradas

    if not piezas_data:
        # No hay datos de piezas, verificar si hay advertencias para retornar
        if warnings:
            return replace_nan({'warnings': warnings})
        else:
            raise HTTPException(status_code=404, detail="No se encontraron datos para las piezas solicitadas.")

    # Generar gráficos solo para las piezas encontradas
    for codigo, info in piezas_data.items():
        # Scrap Global por Máquina (primer análisis)
        df_maquina = pd.DataFrame(info['scrap_maquina'])
        if not df_maquina.empty:
            fig_maquina = px.bar(
                df_maquina,
                x='MAQ',
                y='Porcentaje_Scrap',
                title=f"Scrap Global por Máquina - {codigo}",
                text='Registros',
                color='Porcentaje_Scrap',
                color_continuous_scale='RdYlGn_r'
            )
            fig_maquina.update_layout(xaxis={'type': 'category'})
            info['fig_maquina'] = fig_maquina.to_json()
        else:
            info['fig_maquina'] = None

        # Scrap por Turno
        df_turno = pd.DataFrame(info['scrap_turno'])
        if not df_turno.empty:
            fig_turno = px.line(
                df_turno,
                x='X',
                y='Porcentaje_Scrap',
                color='MAQ',
                markers=True,
                title=f"Tendencia del Scrap por Turno - {codigo}"
            )
            fig_turno.update_layout(xaxis=dict(tickmode='array', tickvals=[1, 2, 3]))
            info['fig_turno'] = fig_turno.to_json()
        else:
            info['fig_turno'] = None

        # Scrap por Operador
        df_operador = pd.DataFrame(info['scrap_operador'])
        if not df_operador.empty:
            fig_operador = px.bar(
                df_operador,
                x='N CTRL',
                y='Porcentaje_Scrap',
                title=f"Scrap por Operador - {codigo}",
                text='Veces_Trabajadas',
                color='Porcentaje_Scrap',
                color_continuous_scale='Viridis'
            )
            fig_operador.update_layout(xaxis={'type': 'category'})
            info['fig_operador'] = fig_operador.to_json()
        else:
            info['fig_operador'] = None

        # Scrap por Tiempo Ciclo (TC REAL)
        df_tc = pd.DataFrame(info['scrap_tc'])
        if not df_tc.empty:
            fig_tc = px.scatter(
                df_tc,
                x='TC REAL',
                y='Porcentaje_Scrap',
                color='MAQ',
                size='Registros',
                hover_data=['Piezas_NOK', 'Piezas_Totales'],
                title=f"Scrap vs. TC REAL - {codigo}"
            )
            info['fig_tc'] = fig_tc.to_json()
        else:
            info['fig_tc'] = None

    response_data = replace_nan(piezas_data)
    if warnings:
        response_data['warnings'] = replace_nan(warnings)

    return response_data

############################################
# Endpoint del Planificador de Producción con Matriz Máquina-Molde
############################################

from functools import lru_cache

@lru_cache(maxsize=1)
def obtener_maquinas_disponibles():
    with sqlite3.connect('produccion.db') as conn:
        df = pd.read_sql_query(
            "SELECT DISTINCT MAQ FROM produccion WHERE MAQ IS NOT NULL",
            conn
        )
    return df["MAQ"].tolist()

@app.get("/maquinas_disponibles")
def maquinas_disponibles():
    try:
        maquinas = obtener_maquinas_disponibles()
        return {"maquinas": maquinas}  # Siempre retornar array
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Nueva función para obtener moldes por código
@lru_cache(maxsize=100)
def obtener_molde_por_codigo(codigo: str) -> str:
    """
    Obtiene el molde correspondiente a un código de pieza.
    """
    with sqlite3.connect('produccion.db') as conn:
        cursor = conn.cursor()
        cursor.execute('''
            SELECT MOLDE FROM produccion
            WHERE CODIGO = ? AND MOLDE IS NOT NULL
            ORDER BY FECHA DESC
            LIMIT 1
        ''', (codigo,))
        resultado = cursor.fetchone()
        return resultado[0] if resultado else None

# Nueva función para validar si una máquina puede usar un molde
@lru_cache(maxsize=200)
def validar_maquina_molde(maquina: str, molde: str) -> bool:
    """
    Verifica si una máquina puede usar un molde específico según la matriz.
    """
    if not molde:
        return False
    
    with sqlite3.connect('produccion.db') as conn:
        cursor = conn.cursor()
        cursor.execute('''
            SELECT permitido FROM maquina_molde
            WHERE maquina = ? AND molde = ?
        ''', (int(maquina), molde))
        resultado = cursor.fetchone()
        return bool(resultado and resultado[0] == 1)

# Nueva función para obtener máquinas válidas para una pieza
def obtener_maquinas_validas_para_pieza(codigo: str, maquinas_disponibles: list) -> list:
    """
    Retorna las máquinas que pueden producir una pieza específica según la matriz máquina-molde.
    """
    molde = obtener_molde_por_codigo(codigo)
    if not molde:
        return []  # Si no tiene molde, no puede producirse en ninguna máquina
    
    maquinas_validas = []
    for maquina in maquinas_disponibles:
        if validar_maquina_molde(str(maquina), molde):
            maquinas_validas.append(maquina)
    
    return maquinas_validas

# Modelo Pydantic para el planificador
class PlanificadorRequest(BaseModel):
    piezas: List[str]
    maquinas: List[str]
    demanda: Dict[str, int]
    capacidad: Dict[str, int]

# Se extrae la función obtener_mejor_tc para poder usarla en otros endpoints
def obtener_mejor_tc(pieza: str, maquina: str) -> dict:
    """
    Obtiene el mejor TC REAL para una pieza y máquina con al menos 5 registros.
    """
    with sqlite3.connect('produccion.db') as conn:
        query = """
                SELECT `TC REAL`,
                       SUM(NOK) as total_nok,
                       SUM(OK + NOK) as total_piezas,
                       COUNT(*) as registros
                FROM produccion
                WHERE CODIGO = ? AND MAQ = ? AND `TC REAL` IS NOT NULL
                GROUP BY `TC REAL`
                HAVING COUNT(*) >= 5
            """
        df = pd.read_sql_query(query, conn, params=(pieza, maquina))
    if df.empty:
        return None
    df['scrap_percent'] = (df['total_nok'] / df['total_piezas']) * 100
    mejor_idx = df['scrap_percent'].idxmin()
    mejor_tc_row = df.loc[mejor_idx]
    return {
        'tc_real': round(mejor_tc_row['TC REAL'], 2),
        'scrap_percent': round(mejor_tc_row['scrap_percent'], 2),
        'registros': int(mejor_tc_row['registros'])
    }

@lru_cache(maxsize=100)
def obtener_mejor_tc_cached(pieza: str, maquina: str) -> dict:
    return obtener_mejor_tc(pieza, maquina)

@app.post("/planificador")
def planificador(request: PlanificadorRequest):
    # Normalización de entradas
    piezas_prod = [p.strip().upper() for p in request.piezas if p.strip()]
    # Se limpian y se filtran solo las máquinas que existen en la base de datos
    maquinas_usuario = [m.strip() for m in request.maquinas if m.strip()]
    maquinas_db = [str(x) for x in obtener_maquinas_disponibles()]
    maquinas_seleccionadas = [m for m in maquinas_usuario if m in maquinas_db]

    # NUEVA VALIDACIÓN: Filtrar combinaciones válidas según matriz máquina-molde
    combinaciones_validas_matriz = []
    piezas_sin_molde = []
    piezas_sin_maquinas_validas = []
    
    for pieza in piezas_prod:
        molde = obtener_molde_por_codigo(pieza)
        if not molde:
            piezas_sin_molde.append(pieza)
            continue
        
        maquinas_validas_pieza = obtener_maquinas_validas_para_pieza(pieza, maquinas_seleccionadas)
        if not maquinas_validas_pieza:
            piezas_sin_maquinas_validas.append(pieza)
            continue
        
        for maquina in maquinas_validas_pieza:
            combinaciones_validas_matriz.append((pieza, maquina))

    # Generar warnings por restricciones de matriz
    warnings_list = []
    if piezas_sin_molde:
        warnings_list.append(f"Piezas sin molde definido (no se pueden asignar): {', '.join(piezas_sin_molde)}")
    if piezas_sin_maquinas_validas:
        warnings_list.append(f"Piezas sin máquinas compatibles según matriz máquina-molde: {', '.join(piezas_sin_maquinas_validas)}")

    # Filtrar piezas válidas para el proceso
    piezas_validas = [p for p in piezas_prod if p not in piezas_sin_molde and p not in piezas_sin_maquinas_validas]

    if not piezas_validas or not combinaciones_validas_matriz:
        warnings_list.append("No hay combinaciones válidas según la matriz máquina-molde; no se asignó producción.")
        results_df = pd.DataFrame([])
        response = {
            "tabla": results_df.to_dict('records'),
            "grafico": None,
            "warnings": warnings_list
        }
        return replace_nan(response)

    # Obtener número de veces producida cada pieza en cada máquina (scrap global)
    veces_producidas_dict = {}
    for pieza in piezas_validas:
        with sqlite3.connect('produccion.db') as conn:
            df_hist = pd.read_sql_query("SELECT * FROM produccion WHERE CODIGO = ?", conn, params=(pieza,))
        if not df_hist.empty:
            counts = df_hist.groupby('MAQ').size().reset_index(name='Registros')
            for _, row in counts.iterrows():
                veces_producidas_dict[(pieza, str(row['MAQ']))] = row['Registros']

    demanda_prod = {k: v for k, v in request.demanda.items() if k in piezas_validas}
    capacidad_prod = request.capacidad

    # Obtener descripciones de las piezas desde la base de datos
    unique_piezas = list(set(piezas_validas))
    descripciones = {}
    if unique_piezas:
        placeholders = ','.join(['?'] * len(unique_piezas))
        query = f"""
            SELECT CODIGO, DESCRIPCIÓN
            FROM produccion
            WHERE CODIGO IN ({placeholders})
            GROUP BY CODIGO
        """
        with sqlite3.connect('produccion.db') as conn:
            df_desc = pd.read_sql_query(query, conn, params=unique_piezas)
        descripciones = df_desc.set_index('CODIGO')['DESCRIPCIÓN'].to_dict()

    # Calcular tasa de scrap para cada combinación válida según matriz
    tasa_scrap_dict = {}
    default_scrap = 0.1
    combinaciones_sin_datos = {}
    combinaciones_forzadas = {}  # Para combinaciones sin datos pero necesarias
    
    for (pieza, maquina) in combinaciones_validas_matriz:
        with sqlite3.connect('produccion.db') as conn:
            df_hist = pd.read_sql_query("SELECT * FROM produccion WHERE CODIGO = ?", conn, params=(pieza,))
        
        df_m = df_hist[df_hist["MAQ"].astype(str) == maquina]
        if not df_m.empty:
            total = df_m["OK"].sum() + df_m["NOK"].sum()
            if total > 0:
                tasa = df_m["NOK"].sum() / total
            else:
                tasa = default_scrap
            tasa_scrap_dict[(pieza, maquina)] = tasa
        else:
            # No hay datos históricos para esta combinación
            if pieza not in combinaciones_sin_datos:
                combinaciones_sin_datos[pieza] = []
            combinaciones_sin_datos[pieza].append(maquina)
    
    # NUEVA LÓGICA: Verificar si alguna pieza no tiene NINGUNA máquina con datos históricos
    # pero SÍ tiene máquinas válidas según matriz
    for pieza in piezas_validas:
        # Obtener máquinas con datos históricos para esta pieza
        maquinas_con_datos = [m for (p, m) in tasa_scrap_dict.keys() if p == pieza]
        # Obtener máquinas válidas según matriz para esta pieza
        maquinas_validas_pieza = [m for (p, m) in combinaciones_validas_matriz if p == pieza]
        
        # Si no tiene datos históricos PERO tiene máquinas válidas en matriz
        if not maquinas_con_datos and maquinas_validas_pieza:
            # Verificar cuáles de las máquinas válidas están en las máquinas seleccionadas
            maquinas_disponibles_para_pieza = [m for m in maquinas_validas_pieza if m in maquinas_seleccionadas]
            
            if maquinas_disponibles_para_pieza:
                # Forzar asignación usando scrap por defecto para todas las máquinas disponibles
                for maquina in maquinas_disponibles_para_pieza:
                    tasa_scrap_dict[(pieza, maquina)] = default_scrap
                    if pieza not in combinaciones_forzadas:
                        combinaciones_forzadas[pieza] = []
                    combinaciones_forzadas[pieza].append(maquina)
                
                # Remover de combinaciones_sin_datos si se forzó la asignación
                if pieza in combinaciones_sin_datos:
                    combinaciones_sin_datos[pieza] = [m for m in combinaciones_sin_datos[pieza] 
                                                     if m not in maquinas_disponibles_para_pieza]
                    if not combinaciones_sin_datos[pieza]:
                        del combinaciones_sin_datos[pieza]

    # Warnings por falta de datos históricos (solo para las que realmente se omitieron)
    if combinaciones_sin_datos:
        msg = "Se omitieron las siguientes combinaciones por falta de datos históricos:\n"
        for pieza, maquinas_omitidas in combinaciones_sin_datos.items():
            msg += f"- {pieza}: {', '.join(maquinas_omitidas)}\n"
        warnings_list.append(msg)
    
    # Warnings por combinaciones forzadas
    if combinaciones_forzadas:
        msg = "Se asignaron las siguientes combinaciones sin datos históricos (scrap estimado 10%):\n"
        for pieza, maquinas_forzadas in combinaciones_forzadas.items():
            msg += f"- {pieza}: {', '.join(maquinas_forzadas)}\n"
        warnings_list.append(msg)

    # Crear la lista de combinaciones válidas finales (matriz + datos históricos + forzadas)
    combinaciones_finales = [(p, m) for (p, m) in tasa_scrap_dict.keys()]
    
    if not combinaciones_finales:
        warnings_list.append("No se encontraron combinaciones con datos históricos válidos; no se asignó producción.")
        results_df = pd.DataFrame([])
        response = {
            "tabla": results_df.to_dict('records'),
            "grafico": None,
            "warnings": warnings_list
        }
        return replace_nan(response)

    ############################################
    # Resolución del problema de optimización
    ############################################
    if len(piezas_validas) == len(maquinas_seleccionadas):
        # Modelo one-to-one estricto (MODIFICADO para usar solo combinaciones válidas)
        
        # Verificar si es posible una asignación 1:1 con las restricciones de matriz
        maquinas_disponibles_para_1a1 = set()
        piezas_con_maquinas_validas = set()
        
        for (pieza, maquina) in combinaciones_validas_matriz:
            maquinas_disponibles_para_1a1.add(maquina)
            piezas_con_maquinas_validas.add(pieza)
        
        # Solo usar el modelo 1:1 si todas las piezas tienen al menos una máquina válida
        if len(piezas_con_maquinas_validas) == len(piezas_validas):
            # Usar tasas de scrap con default 0.1 para combinaciones válidas sin datos
            tasa_scrap_dict_completo = {}
            for (p, m) in combinaciones_validas_matriz:
                if (p, m) in tasa_scrap_dict:
                    # Ya tiene datos históricos o fue forzada
                    tasa_scrap_dict_completo[(p, m)] = tasa_scrap_dict[(p, m)]
                else:
                    # Verificar si esta máquina está en las seleccionadas para esta pieza
                    maquinas_disponibles_para_pieza = [maq for maq in maquinas_seleccionadas 
                                                     if validar_maquina_molde(maq, obtener_molde_por_codigo(p))]
                    if m in maquinas_disponibles_para_pieza:
                        # Solo asignar si la máquina está seleccionada por el usuario
                        tasa_scrap_dict_completo[(p, m)] = 0.1
                        warnings_list.append(
                            f"¡Atención! Combinación {p}-{m} válida en matriz pero sin datos históricos (scrap estimado: 10%)."
                        )

            # Resolver el modelo 1:1 estricto
            problema = pulp.LpProblem("Asignacion_1a1_Matriz", pulp.LpMinimize)
            y = pulp.LpVariable.dicts("Asignacion", combinaciones_validas_matriz, cat=pulp.LpBinary)

            # Restricciones
            for p in piezas_validas:
                combinaciones_pieza = [(p_key, m) for (p_key, m) in combinaciones_validas_matriz if p_key == p]
                problema += pulp.lpSum(y[(p, m)] for (p_key, m) in combinaciones_pieza) == 1, f"Pieza_{p}"
            
            for m in maquinas_seleccionadas:
                combinaciones_maquina = [(p, m_key) for (p, m_key) in combinaciones_validas_matriz if m_key == m]
                if combinaciones_maquina:  # Solo agregar restricción si la máquina tiene combinaciones válidas
                    problema += pulp.lpSum(y[(p, m)] for (p, m_key) in combinaciones_maquina) <= 1, f"Maq_{m}"

            # Función objetivo
            problema += pulp.lpSum(
                tasa_scrap_dict_completo[(p, m)] * demanda_prod[p] * y[(p, m)]
                for (p, m) in combinaciones_validas_matriz
            )

            problema.solve()

            resultados = []
            for (p, m) in combinaciones_validas_matriz:
                if y[(p, m)].varValue == 1:
                    prod = demanda_prod[p]
                    mejor_tc_info = obtener_mejor_tc(p, m)
                    molde = obtener_molde_por_codigo(p)
                    resultados.append({
                        "Pieza": p,
                        "Descripción": descripciones.get(p, "Sin descripción"),
                        "Molde": molde,
                        "Maquina": m,
                        "Produccion": prod,
                        "Veces_Producidas": veces_producidas_dict.get((p, m), 0),
                        "Scrap_Promedio": tasa_scrap_dict_completo.get((p, m), 0.1) * 100,
                        "Mejor_TC": mejor_tc_info['tc_real'] if mejor_tc_info else None,
                        "Scrap_TC": mejor_tc_info['scrap_percent'] if mejor_tc_info else None,
                        "Registros_TC": mejor_tc_info['registros'] if mejor_tc_info else None
                    })
        else:
            # Fallback al modelo continuo si no es posible 1:1
            warnings_list.append("No es posible asignación 1:1 con restricciones de matriz. Usando modelo continuo.")
            # Continuar con modelo continuo...
    
    # Modelo continuo (MODIFICADO para usar solo combinaciones válidas según matriz)
    if len(piezas_validas) != len(maquinas_seleccionadas) or not resultados:
        problema = pulp.LpProblem("Asignacion_Produccion_Matriz", pulp.LpMinimize)
        x = pulp.LpVariable.dicts("Produccion", combinaciones_finales, lowBound=0, cat='Integer')
        problema += pulp.lpSum([tasa_scrap_dict[(p, m)] * x[(p, m)] for (p, m) in combinaciones_finales])
        
        for p in piezas_validas:
            maquinas_para_pieza = [m for (p_key, m) in combinaciones_finales if p_key == p]
            if maquinas_para_pieza:
                problema += pulp.lpSum([x[(p, m)] for m in maquinas_para_pieza]) == demanda_prod[p], f"Demanda_{p}"
            else:
                warnings_list.append(f"No hay máquinas válidas con datos históricos para la pieza {p}.")
        
        for m in maquinas_seleccionadas:
            piezas_para_m = [p for (p, m_key) in combinaciones_finales if m_key == m]
            if piezas_para_m:
                problema += pulp.lpSum([x[(p, m)] for p in piezas_para_m]) <= capacidad_prod[m], f"Capacidad_{m}"
        
        problema.solve()
        
        resultados = []
        for (p, m) in combinaciones_finales:
            valor = x[(p, m)].varValue
            if valor is not None and valor > 0:
                prod_val = int(valor)
                mejor_tc_info = obtener_mejor_tc(p, m)
                molde = obtener_molde_por_codigo(p)
                resultados.append({
                    "Pieza": p,
                    "Descripción": descripciones.get(p, "Sin descripción"),
                    "Molde": molde,
                    "Maquina": m,
                    "Produccion": prod_val,
                    "Veces_Producidas": veces_producidas_dict.get((p, m), 0),
                    "Scrap_Promedio": tasa_scrap_dict.get((p, m), 0.1) * 100,
                    "Mejor_TC": mejor_tc_info['tc_real'] if mejor_tc_info else None,
                    "Scrap_TC": mejor_tc_info['scrap_percent'] if mejor_tc_info else None,
                    "Registros_TC": mejor_tc_info['registros'] if mejor_tc_info else None
                })

    results_df = pd.DataFrame(resultados)
    if not results_df.empty:
        fig_asignacion = px.bar(
            results_df,
            x="Pieza",
            y="Produccion",
            color="Maquina",
            title="Producción asignada por pieza y máquina (validada por matriz molde)",
            text="Scrap_Promedio"
        )
        grafico_json = fig_asignacion.to_json()
    else:
        grafico_json = None

    # Calcular scrap_global
    scrap_total = 0
    produccion_total = 0
    for item in resultados:
        scrap_total += (item["Scrap_Promedio"] / 100) * item["Produccion"]
        produccion_total += item["Produccion"]
    scrap_global = (scrap_total / produccion_total) * 100 if produccion_total > 0 else 0

    response = {
        "tabla": results_df.to_dict('records'),
        "grafico": grafico_json,
        "warnings": warnings_list,
        "scrap_global": round(scrap_global, 2)
    }
    return replace_nan(response)

@app.post("/planificador/registrar-produccion")
async def registrar_produccion_planificador(produccion: list[dict]):
    try:
        with sqlite3.connect('produccion.db') as conn:
            c = conn.cursor()
            
            # Eliminar tabla existente (solo para desarrollo)
            c.execute("DROP TABLE IF EXISTS planificador_inyeccion")
            
            # Crear nueva tabla con estructura actualizada
            c.execute('''CREATE TABLE IF NOT EXISTS planificador_inyeccion
                        (id INTEGER PRIMARY KEY AUTOINCREMENT,
                        maquina TEXT,
                        codigo TEXT,
                        tiempo_ciclo REAL,
                        cavidades INTEGER,
                        cantidad INTEGER,
                        eficiencia REAL,
                        tiempo_inyeccion REAL,
                        fecha_inicio TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                        estado TEXT DEFAULT 'En progreso')''')
            
            for item in produccion:
                # Validación adicional para cavidades
                cavidades = item.get('cavidades', 1)
                if cavidades < 1:
                    cavidades = 1  # Forzar mínimo 1 cavidad
                
                ciclos_necesarios = item['cantidad'] / cavidades
                tiempo_inyeccion = (ciclos_necesarios * item['tiempo_ciclo']) / max(item.get('eficiencia', 100) / 100, 0.01)  # Evitar división por cero
                
                c.execute('''INSERT INTO planificador_inyeccion 
                            (maquina, codigo, tiempo_ciclo, cavidades, cantidad, eficiencia, tiempo_inyeccion)
                            VALUES (?, ?, ?, ?, ?, ?, ?)''',
                         (item.get('maquina', ''),
                          item.get('codigo', ''),
                          item.get('tiempo_ciclo', 0),
                          cavidades,
                          item.get('cantidad', 0),
                          item.get('eficiencia', 100),
                          tiempo_inyeccion))
            
            conn.commit()
            
        return {"message": "Programación iniciada", "total_ordenes": len(produccion)}
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/obtener-descripcion/{codigo}")
async def obtener_descripcion(codigo: str):
    try:
        with sqlite3.connect('produccion.db') as conn:
            cursor = conn.cursor()
            cursor.execute('''
                SELECT DESCRIPCIÓN, MOLDE FROM produccion
                WHERE CODIGO = ?
                ORDER BY FECHA DESC
                LIMIT 1
            ''', (codigo,))
            resultado = cursor.fetchone()
            return {
                "descripcion": resultado[0] if resultado else "No encontrado",
                "molde": resultado[1] if resultado else "Sin molde"
            }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Nuevo endpoint para consultar la matriz máquina-molde
@app.get("/matriz-maquina-molde/{codigo}")
async def obtener_maquinas_validas_codigo(codigo: str):
    """
    Retorna las máquinas que pueden producir un código específico según la matriz máquina-molde.
    """
    try:
        molde = obtener_molde_por_codigo(codigo)
        if not molde:
            return {"codigo": codigo, "molde": None, "maquinas_validas": []}
        
        maquinas_disponibles = obtener_maquinas_disponibles()
        maquinas_validas = obtener_maquinas_validas_para_pieza(codigo, maquinas_disponibles)
        
        return {
            "codigo": codigo,
            "molde": molde,
            "maquinas_validas": maquinas_validas
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

############################################
# Nuevo Endpoint: Cálculo de Piezas Plásticas
############################################

# Faltan estas definiciones de modelos antes de usarlas en los endpoints
class MovimientoPieza(BaseModel):
    codigo_pieza: str
    cantidad: int

class ConteoFisico(BaseModel):
    codigo_pieza: str
    cantidad: int
    fecha_conteo: Optional[str] = None

class ConteoFisicoPT(BaseModel):
    pt_codigo: str
    cantidad: int
    fecha_conteo: Optional[str] = None

class ConteoFisicoPTBulk(BaseModel):
    pt_conteos: List[ConteoFisicoPT]

# ======== ENDPOINTS DE INVENTARIO ========
# Modelo individual de movimiento
class MovimientoPieza(BaseModel):
    codigo_pieza: str
    cantidad: int

# Modelo Bulk: envuelve una lista de movimientos
class MovimientoPiezaBulk(BaseModel):
    movimientos: List[MovimientoPieza]

@app.post("/inventario/registrar-movimiento-bulk")
async def registrar_movimiento_bulk(movimiento_bulk: MovimientoPiezaBulk, tipo: str = Query(...)): # Usar Query para el tipo en URL
    # Validar el tipo de movimiento
    valid_types = ['inyeccion', 'ensamble', 'salida_pt', 'ajuste_pt']
    if tipo not in valid_types:
        raise HTTPException(status_code=400, detail=f"Tipo de movimiento inválido. Tipos permitidos: {', '.join(valid_types)}")

    warnings_list = []   # Lista para acumular advertencias
    processed_count = 0  # Contador de movimientos procesados

    conn = None # Inicializar conexión fuera del try para el rollback
    try:
        with get_db() as conn:
            cursor = conn.cursor()
            # --- Iniciar Transacción ---
            # Es CRUCIAL que todas las operaciones (insertar historial y actualizar stock)
            # para cada movimiento se realicen dentro de una transacción.
            # Si algo falla, se debe hacer rollback para mantener la consistencia.
            cursor.execute("BEGIN TRANSACTION")

            if tipo == 'ensamble':
                # Procesar cada ensamble de PT
                for mov in movimiento_bulk.movimientos:
                    # Asegurarse de eliminar espacios y convertir a mayúsculas (buena práctica)
                    pt_codigo = mov.codigo_pieza.strip().upper()

                    # Validar que el PT exista en pt_componentes
                    pt_valido = cursor.execute(
                        "SELECT 1 FROM pt_componentes WHERE pt_codigo = ? LIMIT 1",
                        (pt_codigo,)
                    ).fetchone()
                    if not pt_valido:
                        warnings_list.append(f"El PT '{pt_codigo}' no existe o no tiene componentes definidos. Movimiento ignorado.")
                        continue # Salta al siguiente movimiento en el bucle

                    # Obtener componentes y cantidades necesarias para este PT
                    componentes = cursor.execute(
                        "SELECT pieza_codigo, cantidad FROM pt_componentes WHERE pt_codigo = ?",
                        (pt_codigo,)
                    ).fetchall() # fetchall() si quieres todos los componentes de una vez

                    # --- 1. Registrar movimiento de PTs (historial) ---
                    pt_cantidad_movimiento = mov.cantidad # Cantidad de PTs ensamblados (positivo)
                    cursor.execute(
                        "INSERT INTO movimientos_pts (pt_codigo, tipo, cantidad) VALUES (?, ?, ?)",
                        (pt_codigo, 'ensamble', pt_cantidad_movimiento)
                    )

                    # --- 2. Actualizar stock de PTs ---
                    # Sumar la cantidad de PTs ensamblados al stock actual de PTs
                    cursor.execute(
                        """
                        INSERT INTO stock_actual_pts (pt_codigo, cantidad, fecha_actualizacion)
                        VALUES (?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(pt_codigo) DO UPDATE SET
                            cantidad = stock_actual_pts.cantidad + excluded.cantidad,
                            fecha_actualizacion = CURRENT_TIMESTAMP
                        """,
                        (pt_codigo, pt_cantidad_movimiento)
                    )


                    # Procesar el consumo de cada componente para este ensamble
                    for componente in componentes:
                        componente_codigo = componente['pieza_codigo'].strip().upper()
                        cantidad_por_pt = componente['cantidad']
                        cantidad_total_consumida = cantidad_por_pt * mov.cantidad # Cantidad total del componente consumida

                        # --- 3. Registrar movimiento de componentes (historial) ---
                        # Se registra como un movimiento negativo (consumo)
                        cursor.execute(
                            "INSERT INTO movimientos_piezas (codigo_pieza, tipo, cantidad) VALUES (?, ?, ?)",
                            (componente_codigo, 'ensamble', -1 * cantidad_total_consumida) # Cantidad negativa por consumo
                        )

                        # --- 4. Actualizar stock de componentes ---
                        # Restar la cantidad consumida del stock actual de componentes
                        cursor.execute(
                            """
                            INSERT INTO stock_actual (codigo_pieza, cantidad, fecha_actualizacion)
                            VALUES (?, ?, CURRENT_TIMESTAMP)
                            ON CONFLICT(codigo_pieza) DO UPDATE SET
                                cantidad = stock_actual.cantidad + excluded.cantidad, -- excluded.cantidad es negativo aquí
                                fecha_actualizacion = CURRENT_TIMESTAMP
                            """,
                            (componente_codigo, -1 * cantidad_total_consumida) # Cantidad negativa para restar
                        )

                    processed_count += 1 # Contar el ensamble de PT como un movimiento procesado

            elif tipo == 'inyeccion':
                for mov in movimiento_bulk.movimientos:
                    codigo_pieza_stripped = mov.codigo_pieza.strip().upper()

                    # Validar que la pieza exista en pp_tiempos (asumiendo que solo piezas con tiempo de ciclo/descripción se 'inyectan')
                    # O podrías simplemente permitir la inyección de cualquier pieza si tu lógica lo permite
                    pieza_valida = cursor.execute(
                        "SELECT 1 FROM pp_tiempos WHERE pieza_codigo = ? LIMIT 1",
                        (codigo_pieza_stripped,)
                    ).fetchone()

                    if not pieza_valida:
                        warnings_list.append(f"La pieza '{codigo_pieza_stripped}' no se encontró en el catálogo (pp_tiempos). Movimiento ignorado.")
                        continue # Salta al siguiente movimiento

                    cantidad_inyectada = mov.cantidad # Cantidad inyectada (positivo)

                    # --- 1. Registrar movimiento de piezas (historial) ---
                    cursor.execute(
                        "INSERT INTO movimientos_piezas (codigo_pieza, tipo, cantidad) VALUES (?, ?, ?)",
                        (codigo_pieza_stripped, tipo, cantidad_inyectada)
                    )

                    # --- 2. Actualizar stock de componentes ---
                    # Sumar la cantidad inyectada al stock actual de componentes
                    cursor.execute(
                        """
                        INSERT INTO stock_actual (codigo_pieza, cantidad, fecha_actualizacion)
                        VALUES (?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(codigo_pieza) DO UPDATE SET
                            cantidad = stock_actual.cantidad + excluded.cantidad,
                            fecha_actualizacion = CURRENT_TIMESTAMP
                        """,
                        (codigo_pieza_stripped, cantidad_inyectada)
                    )
                    processed_count += 1 # Contar la inyección como un movimiento procesado

            elif tipo == 'salida_pt':
                for mov in movimiento_bulk.movimientos:
                    pt_codigo = mov.codigo_pieza.strip().upper()
                    cantidad_salida = mov.cantidad # Cantidad de PTs que salen (positivo)

                     # Opcional: Validar si el PT existe en el catálogo pt_descripciones
                     # pt_valido = cursor.execute("SELECT 1 FROM pt_descripciones WHERE pt_codigo = ? LIMIT 1", (pt_codigo,)).fetchone()
                     # if not pt_valido:
                     #    warnings_list.append(f"El PT '{pt_codigo}' no se encontró en el catálogo (pt_descripciones). Movimiento ignorado.")
                     #    continue # Salta al siguiente movimiento


                    # --- 1. Registrar movimiento de PTs (historial) ---
                    # Se registra como un movimiento negativo (salida)
                    cursor.execute(
                        "INSERT INTO movimientos_pts (pt_codigo, tipo, cantidad) VALUES (?, ?, ?)",
                        (pt_codigo, 'salida', -1 * cantidad_salida)
                    )

                    # --- 2. Actualizar stock de PTs ---
                    # Restar la cantidad de PTs que salen del stock actual de PTs
                    cursor.execute(
                        """
                        INSERT INTO stock_actual_pts (pt_codigo, cantidad, fecha_actualizacion)
                        VALUES (?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(pt_codigo) DO UPDATE SET
                            cantidad = stock_actual_pts.cantidad + excluded.cantidad, -- excluded.cantidad es negativo aquí
                            fecha_actualizacion = CURRENT_TIMESTAMP
                        """,
                        (pt_codigo, -1 * cantidad_salida) # Cantidad negativa para restar
                    )
                    processed_count += 1 # Contar la salida como un movimiento procesado

            elif tipo == 'ajuste_pt':
                for mov in movimiento_bulk.movimientos:
                    pt_codigo = mov.codigo_pieza.strip().upper()
                    cantidad_ajuste = mov.cantidad # Puede ser positivo o negativo

                    # Opcional: Validar si el PT existe en el catálogo pt_descripciones
                     # pt_valido = cursor.execute("SELECT 1 FROM pt_descripciones WHERE pt_codigo = ? LIMIT 1", (pt_codigo,)).fetchone()
                     # if not pt_valido:
                     #    warnings_list.append(f"El PT '{pt_codigo}' no se encontró en el catálogo (pt_descripciones). Movimiento ignorado.")
                     #    continue # Salta al siguiente movimiento


                    # --- 1. Registrar movimiento de PTs (historial) ---
                    # Se registra con la cantidad tal cual (puede ser + o -)
                    cursor.execute(
                        "INSERT INTO movimientos_pts (pt_codigo, tipo, cantidad) VALUES (?, ?, ?)",
                        (pt_codigo, 'ajuste', cantidad_ajuste)
                    )

                    # --- 2. Actualizar stock de PTs ---
                    # Sumar o restar la cantidad de ajuste al stock actual de PTs
                    cursor.execute(
                        """
                        INSERT INTO stock_actual_pts (pt_codigo, cantidad, fecha_actualizacion)
                        VALUES (?, ?, CURRENT_TIMESTAMP)
                        ON CONFLICT(pt_codigo) DO UPDATE SET
                            cantidad = stock_actual_pts.cantidad + excluded.cantidad, -- excluded.cantidad puede ser + o -
                            fecha_actualizacion = CURRENT_TIMESTAMP
                        """,
                        (pt_codigo, cantidad_ajuste) # Cantidad tal cual para sumar/restar
                    )
                    processed_count += 1 # Contar el ajuste como un movimiento procesado

            # --- Si llegamos aquí sin excepción, confirmar la transacción ---
            conn.commit()
            mensaje_final = f"{processed_count} movimientos registrados y stock actualizado."

    except Exception as e:
        # --- Si ocurre una excepción, hacer rollback ---
        if conn:
            try:
                conn.rollback()
                print("Rollback successful due to exception.")
            except Exception as rb_e:
                print(f"Error during rollback: {rb_e}")

        print(f"Error al procesar movimientos en bulk: {e}")
        # Lanzar una HTTPException para informar al cliente
        raise HTTPException(status_code=500, detail=f"Error interno al registrar movimientos en bulk: {str(e)}")

    # Retornar la respuesta de éxito (solo se llega aquí si el commit fue exitoso)
    return {
        "mensaje": mensaje_final,
        "advertencias": warnings_list
    }

class ConteoFisicoPTBulk(BaseModel):
    pt_conteos: List[ConteoFisicoPT]

@app.post("/inventario/registrar-conteo-pt")
async def registrar_conteo_pt_bulk(conteo_bulk: ConteoFisicoPTBulk):
    """
    Registra conteos físicos de Productos Terminados (PTs) en bulk.
    Actualiza directamente la tabla stock_actual_pts con la cantidad contada
    y registra el conteo en la tabla conteos_fisicos_pts (historial).
    """
    warnings_list = []
    processed_count = 0

    conn = None # Inicializar conexión para el bloque finally
    cursor = None # Inicializar cursor

    try:
        # --- Gestión Explícita de Conexión y Transacción ---
        conn = sqlite3.connect('produccion.db')
        conn.row_factory = sqlite3.Row # Permite acceder a las columnas por nombre
        cursor = conn.cursor()

        cursor.execute("BEGIN TRANSACTION") # Iniciar la transacción

        for conteo in conteo_bulk.pt_conteos:
            # Asegurarse de eliminar espacios y convertir a mayúsculas
            pt_codigo = conteo.pt_codigo.strip().upper()
            cantidad_conteo = conteo.cantidad

            # --- VALIDACIÓN DEL pt_codigo ---
            # Validar que el PT exista en pt_descripciones (más adecuado para validar PTs que pt_componentes)
            pt_valido = cursor.execute(
                "SELECT 1 FROM pt_descripciones WHERE pt_codigo = ? LIMIT 1",
                (pt_codigo,)
            ).fetchone()
            if not pt_valido:
                warnings_list.append(f"El PT '{pt_codigo}' no es válido o no existe en el catálogo de PTs. Conteo ignorado.")
                continue # Saltar al siguiente conteo de PT

            # --- Lógica Anterior Eliminada ---
            # Ya NO necesitamos eliminar movimientos posteriores al último conteo
            # Ya NO necesitamos calcular el stock actual a partir de movimientos
            # Ya NO necesitamos calcular la diferencia e insertar un ajuste

            # --- 1. Actualizar stock actual de PTs ---
            # Insertar si no existe, o SOBREESCRIBIR la cantidad si ya existe
            cursor.execute(
                """
                INSERT INTO stock_actual_pts (pt_codigo, cantidad, fecha_actualizacion)
                VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(pt_codigo) DO UPDATE SET
                    cantidad = excluded.cantidad, -- Aquí SOBREESCRIBIMOS con la cantidad contada
                    fecha_actualizacion = CURRENT_TIMESTAMP
                """,
                (pt_codigo, cantidad_conteo) # Usamos la cantidad contada directamente
            )

            # --- 2. Registrar el conteo físico (historial) ---
            # Esto se mantiene para tener un registro de cuándo se hicieron los conteos
            cursor.execute(
                "INSERT INTO conteos_fisicos_pts (pt_codigo, cantidad, fecha_conteo) VALUES (?, ?, CURRENT_TIMESTAMP)",
                (pt_codigo, cantidad_conteo)
            )
            processed_count += 1 # Contar el conteo como procesado

        # --- Si no hubo errores en el bucle, confirmar la transacción ---
        conn.commit()
        mensaje_final = f"{processed_count} conteos de PT registrados y stock actualizado."

    except Exception as e:
        # --- Si ocurrió una excepción, hacer rollback ---
        if conn: # Asegurarse de que la conexión fue abierta
            try:
                conn.rollback()
                print("Rollback exitoso debido a una excepción.")
            except Exception as rb_e:
                print(f"Error durante el rollback: {rb_e}")

        print(f"Error al registrar conteos de PT en bulk: {e}")
        # Lanzar una HTTPException para informar al cliente
        raise HTTPException(status_code=500, detail=f"Error interno al registrar conteos de PT en bulk: {str(e)}")

    finally:
        # --- Cerrar la conexión al finalizar, haya habido error o no ---
        if conn:
            conn.close()

    # Retornar la respuesta de éxito (solo se llega aquí si el bloque try se completó y el commit fue exitoso)
    return {
        "mensaje": mensaje_final,
        "advertencias": warnings_list
    }

@app.get("/inventario/historial-conteos")
async def obtener_historial_conteos():
    try:
        with get_db() as conn:
            cursor = conn.execute("""
                SELECT codigo_pieza, cantidad, fecha_conteo 
                FROM conteos_fisicos 
                ORDER BY fecha_conteo DESC
            """)
            return [dict(row) for row in cursor.fetchall()]
    except sqlite3.Error as e:
        raise HTTPException(status_code=500, detail=str(e))
    
@app.get("/inventario/piezas-disponibles")
async def obtener_piezas_disponibles():
    try:
        with get_db() as conn:
            cursor = conn.execute("SELECT DISTINCT codigo_pieza FROM movimientos_piezas")
            return [row["codigo_pieza"] for row in cursor.fetchall()]
    except sqlite3.Error as e:
        raise HTTPException(status_code=500, detail=str(e))

class ConteoFisicoBulk(BaseModel):
    conteos: List[ConteoFisico]

@app.post("/inventario/registrar-conteo-bulk")
async def registrar_conteo_bulk(conteo_bulk: ConteoFisicoBulk):
    """
    Registra conteos físicos de Componentes (Piezas) en bulk.
    Actualiza directamente la tabla stock_actual con la cantidad contada
    y registra el conteo en la tabla conteos_fisicos (historial de conteos de componentes).
    """
    warnings_list = []
    processed_count = 0

    conn = None # Inicializar conexión para el bloque finally
    cursor = None # Inicializar cursor

    try:
        # --- Gestión Explícita de Conexión y Transacción ---
        conn = sqlite3.connect('produccion.db')
        conn.row_factory = sqlite3.Row # Permite acceder a las columnas por nombre
        cursor = conn.cursor()

        cursor.execute("BEGIN TRANSACTION") # Iniciar la transacción

        for conteo in conteo_bulk.conteos:
            # Asegurarse de eliminar espacios y convertir a mayúsculas
            codigo_pieza = conteo.codigo_pieza.strip().upper()
            cantidad_conteo = conteo.cantidad

            # --- VALIDACIÓN DE LA PIEZA ---
            # Validar que la pieza exista en pp_tiempos (asumiendo que es el catálogo de piezas)
            pieza_valida = cursor.execute(
                "SELECT 1 FROM pp_tiempos WHERE pieza_codigo = ? LIMIT 1",
                (codigo_pieza,)
            ).fetchone()
            if not pieza_valida:
                warnings_list.append(f"La pieza '{codigo_pieza}' no existe en el catálogo (pp_tiempos). Conteo ignorado.")
                continue # Saltar al siguiente conteo de pieza

            # --- Lógica Anterior Eliminada ---
            # Ya NO necesitamos obtener fecha del último conteo
            # Ya NO necesitamos eliminar movimientos posteriores
            # Ya NO necesitamos calcular sum_base
            # Ya NO necesitamos calcular diferencia
            # Ya NO necesitamos insertar ajuste en movimientos_piezas

            # --- 1. Actualizar stock actual de Componentes ---
            # Insertar si no existe, o SOBREESCRIBIR la cantidad si ya existe
            cursor.execute(
                """
                INSERT INTO stock_actual (codigo_pieza, cantidad, fecha_actualizacion)
                VALUES (?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(codigo_pieza) DO UPDATE SET
                    cantidad = excluded.cantidad, -- Aquí SOBREESCRIBIMOS con la cantidad contada
                    fecha_actualizacion = CURRENT_TIMESTAMP
                """,
                (codigo_pieza, cantidad_conteo) # Usamos la cantidad contada directamente
            )

            # --- 2. Registrar el conteo físico (historial) ---
            # Asumimos que existe una tabla 'conteos_fisicos' para componentes
            cursor.execute(
                "INSERT INTO conteos_fisicos (codigo_pieza, cantidad, fecha_conteo) VALUES (?, ?, CURRENT_TIMESTAMP)",
                (codigo_pieza, cantidad_conteo)
            )
            processed_count += 1 # Contar el conteo como procesado

        # --- Si no hubo errores en el bucle, confirmar la transacción ---
        conn.commit()
        mensaje_final = f"{processed_count} conteos de componentes registrados y stock actualizado."

    except Exception as e:
        # --- Si ocurrió una excepción, hacer rollback ---
        if conn: # Asegurarse de que la conexión fue abierta
            try:
                conn.rollback()
                print("Rollback exitoso debido a una excepción.")
            except Exception as rb_e:
                print(f"Error durante el rollback: {rb_e}")

        print(f"Error al registrar conteos de componentes en bulk: {e}")
        # Lanzar una HTTPException para informar al cliente
        raise HTTPException(status_code=500, detail=f"Error interno al registrar conteos de componentes en bulk: {str(e)}")

    finally:
        # --- Cerrar la conexión al finalizar, haya habido error o no ---
        if conn:
            conn.close()

    # Retornar la respuesta de éxito (solo se llega aquí si el bloque try se completó y el commit fue exitoso)
    return {
        "mensaje": mensaje_final,
        "advertencias": warnings_list
    }

    
# Backend: Modificar endpoints para incluir descripción

@app.get("/inventario/stock-actual")
async def obtener_stock_actual():
    """
    Obtiene el stock actual de Componentes (Piezas) leyendo
    directamente de la tabla stock_actual.
    """
    try:
        with get_db() as conn:
            cursor = conn.execute("""
                SELECT
                    s.codigo_pieza,
                    pt.descripcion,        -- Obtener descripción de la tabla pp_tiempos
                    s.cantidad,            -- Leer la cantidad directamente de la tabla de stock
                    s.fecha_actualizacion  -- Leer la fecha de actualización de la tabla de stock
                FROM stock_actual s
                LEFT JOIN pp_tiempos pt ON s.codigo_pieza = pt.pieza_codigo
                -- Opcional: Si solo quieres mostrar piezas con stock > 0, puedes añadir:
                -- WHERE s.cantidad > 0
                ORDER BY s.codigo_pieza -- Opcional: Ordenar por código de pieza
            """)
            # Convertir los resultados a una lista de diccionarios
            # Aplicar max(0, cantidad) si no quieres mostrar stock negativo en el frontend
            # Aunque si la lógica de registro permite stock negativo temporalmente,
            # podrías querer mostrarlo tal cual. Lo mantendremos tal cual por ahora.
            return [dict(row) for row in cursor.fetchall()]
    except sqlite3.Error as e:
        print(f"Error al obtener stock actual de componentes: {e}")
        raise HTTPException(status_code=500, detail=f"Error interno al obtener stock de componentes: {str(e)}")

    
@app.get("/inventario/historial-movimientos")
async def obtener_historial_movimientos():
    try:
        with get_db() as conn:
            cursor = conn.execute("""
                SELECT 
                    mp.codigo_pieza,
                    pt.descripcion,
                    mp.tipo,
                    mp.cantidad,
                    mp.fecha_registro 
                FROM movimientos_piezas mp
                LEFT JOIN pp_tiempos pt ON mp.codigo_pieza = pt.pieza_codigo
                ORDER BY mp.fecha_registro DESC 
                LIMIT 100
            """)
            return [dict(row) for row in cursor.fetchall()]
    except sqlite3.Error as e:
        raise HTTPException(status_code=500, detail=str(e))

# Nuevo endpoint para obtener PTs válidos
@app.get("/inventario/pts-disponibles")
async def obtener_pts_disponibles():
    try:
        with get_db() as conn:
            cursor = conn.execute("SELECT DISTINCT pt_codigo FROM pt_componentes")
            return [row["pt_codigo"] for row in cursor.fetchall()]
    except sqlite3.Error as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/inventario/stock-actual-pts")
async def obtener_stock_actual_pts():
    """
    Obtiene el stock actual de Productos Terminados (PTs) leyendo
    directamente de la tabla stock_actual_pts.
    Incluye la fecha de última actualización con el alias esperado por el frontend.
    """
    try:
        with get_db() as conn:
            cursor = conn.execute("""
                SELECT
                    s.pt_codigo,
                    pd.descripcion_pt AS descripcion, -- Obtener descripción de la tabla de descripciones
                    s.cantidad AS cantidad_stock,    -- Leer la cantidad directamente de la tabla de stock
                    s.fecha_actualizacion AS fecha_ultima_actualizacion -- *** CAMBIO AQUÍ: Alias para coincidir con el frontend ***
                FROM stock_actual_pts s
                LEFT JOIN pt_descripciones pd ON s.pt_codigo = pd.pt_codigo
                -- Opcional: Si solo quieres mostrar PTs con stock > 0, puedes añadir:
                -- WHERE s.cantidad > 0
                ORDER BY s.pt_codigo -- Opcional: Ordenar por código de PT
            """)
            # Convertir los resultados a una lista de diccionarios
            # SQLite CURRENT_TIMESTAMP devuelve un string en formato 'YYYY-MM-DD HH:MM:SS'
            # El frontend (DataTables) debería poder manejar este formato por defecto.
            return [dict(row) for row in cursor.fetchall()]
    except sqlite3.Error as e:
        print(f"Error al obtener stock actual de PTs: {e}")
        raise HTTPException(status_code=500, detail=f"Error interno al obtener stock de PTs: {str(e)}")
    
class PlanProduccionItem(BaseModel):
    pt_codigo: str
    cantidad: int

class PlanProduccionBulk(BaseModel):
    plan: List[PlanProduccionItem]

# Nuevo modelo actualizado para representar un PT relacionado que usa un componente
class RelatedPT(BaseModel):
    pt_codigo: str
    pt_descripcion: str = None
    cantidad_por_pt: float  # Cantidad requerida por cada unidad de PT
    total_consumido_por_pt: float  # Total consumido en el plan para este PT

# Actualizamos el modelo ComponenteConsumo para incluir la lista de PTs relacionados
class ComponenteConsumo(BaseModel):
    componente_codigo: str
    componente_descripcion: Optional[str] = None
    pt_codigo: str  # PT code para *esta* instancia en la fila principal de la tabla
    pt_descripcion: str = None  # Descripción del PT para *esta* instancia
    cantidad_por_pt: float  # Cantidad de este componente por *este* PT (en la fila principal)
    cantidad_total_requerida_este_pt: float  # Cantidad total de este componente necesaria para la cantidad planificada de *este* PT
    stock_actual_inicial: float  # Stock inicial de este componente único (antes de todo el plan)
    stock_restante_final: float  # Stock final de este componente único (después de consumir para todo el plan)
    alerta: str
    related_pts: List[RelatedPT]  # Lista de todos los PTs en el plan que usan este componente


@app.post("/inventario/calcular-consumo-pt")
async def calcular_consumo_pt(plan_produccion_bulk: PlanProduccionBulk) -> List[ComponenteConsumo]:
    """
    Calcula el consumo estimado de componentes para un plan de producción de PTs.
    Obtiene el stock actual inicial de la tabla stock_actual.
    """
    # Diccionario para agregar la cantidad total requerida por cada componente único en todo el plan
    total_component_requirements: dict[str, float] = {}
    # Lista para mantener los ítems del plan de producción original
    all_pt_codes_in_plan_items = plan_produccion_bulk.plan

    conn = None # Inicializar conexión para el bloque finally
    cursor = None # Inicializar cursor

    try:
        # --- Gestión Explícita de Conexión ---
        # Para este endpoint de solo lectura (de stock y pt_componentes), no necesitamos una transacción BEGIN/COMMIT/ROLLBACK
        # pero mantenemos la gestión explícita de la conexión para consistencia.
        conn = sqlite3.connect('produccion.db')
        conn.row_factory = sqlite3.Row # Permite acceder a las columnas por nombre
        cursor = conn.cursor()


        # --- Paso 1: Calcular la cantidad necesaria por componente por PT en el plan y agregar el total por componente único ---
        # component_usage_by_pt_in_plan: dict[str, dict[str, float]] = {}  # {codigo_componente: {codigo_pt: cantidad_por_pt}} # No se usa directamente en la respuesta final, solo para related_pts
        total_component_requirements: dict[str, float] = {}
        unique_component_codes_needed = set()
        unique_pt_codes_in_plan = set()  # Para obtener descripciones de PTs de forma eficiente
        # Nuevo diccionario para cantidad total planificada por PT
        pt_planned_quantities = {}

        for item_plan in all_pt_codes_in_plan_items:  # Iteramos sobre cada ítem del plan de producción original
            pt_codigo_plan = item_plan.pt_codigo.strip().upper() # Limpiar y convertir a mayúsculas
            cantidad_planificada_pt = item_plan.cantidad
            unique_pt_codes_in_plan.add(pt_codigo_plan)

            # Validar que el PT exista en pt_componentes o pt_descripciones
            pt_valido = cursor.execute(
                "SELECT 1 FROM pt_componentes WHERE pt_codigo = ? LIMIT 1",
                (pt_codigo_plan,)
            ).fetchone()
            if not pt_valido:
                # Si el PT no tiene componentes definidos, no podemos calcular consumo para él.
                # Podríamos añadir una advertencia aquí si fuera necesario, pero el plan lo ignora si no hay componentes.
                continue

            # Registrar cantidad planificada por PT
            if pt_codigo_plan in pt_planned_quantities:
                pt_planned_quantities[pt_codigo_plan] += cantidad_planificada_pt
            else:
                pt_planned_quantities[pt_codigo_plan] = cantidad_planificada_pt

            # Obtener los componentes necesarios para este PT específico del plan
            componentes_pt_plan = cursor.execute( # Usar cursor explícito
                "SELECT pieza_codigo, cantidad FROM pt_componentes WHERE pt_codigo = ?",
                (pt_codigo_plan,)
            ).fetchall()

            for componente_info in componentes_pt_plan:
                pieza_codigo = componente_info['pieza_codigo'].strip().upper() # Limpiar y convertir a mayúsculas
                cantidad_por_pt = float(componente_info['cantidad'])
                cantidad_requerida_para_este_pt_instancia = cantidad_por_pt * cantidad_planificada_pt

                # Agregar al total requerido para este componente único (multiplicado por la cantidad planificada del PT)
                if pieza_codigo in total_component_requirements:
                    total_component_requirements[pieza_codigo] += cantidad_requerida_para_este_pt_instancia
                else:
                    total_component_requirements[pieza_codigo] = cantidad_requerida_para_este_pt_instancia

                # Registrar el código del componente único que se necesita
                unique_component_codes_needed.add(pieza_codigo)

        # --- Paso 2: Obtener el stock actual inicial para cada componente único ---
        initial_stock_levels: dict[str, float] = {}
        if unique_component_codes_needed:
            # --- CAMBIO AQUÍ: Leer de stock_actual en lugar de movimientos_piezas ---
            stock_cursor = cursor.execute( # Usar cursor explícito
                f"""
                SELECT codigo_pieza, cantidad
                FROM stock_actual
                WHERE codigo_pieza IN ({','.join(['?'] * len(unique_component_codes_needed))})
                """,
                list(unique_component_codes_needed)
            )
            for row in stock_cursor.fetchall():
                initial_stock_levels[row['codigo_pieza']] = float(row['cantidad']) if row['cantidad'] is not None else 0.0

            # --- Paso 3: Calcular el stock restante final y el nivel de alerta por componente único ---
            final_stock_levels: dict[str, float] = {}
            component_alerts: dict[str, str] = {}

            for componente_codigo_unico, total_requerido_unico in total_component_requirements.items():
                stock_inicial_unico = initial_stock_levels.get(componente_codigo_unico, 0.0)
                stock_restante_final_unico = stock_inicial_unico - total_requerido_unico
                final_stock_levels[componente_codigo_unico] = stock_restante_final_unico

                # Determinar el nivel de alerta basado en el stock restante final
                alerta_unico = "ok"  # Nivel por defecto (verde)
                if stock_restante_final_unico <= 0:
                    alerta_unico = "urgente"  # Rojo: No alcanza la demanda total
                # Amarillo: Alcanza, pero queda poco (ej. menos del 20% de lo requerido total de este componente)
                # Aseguramos que total_requerido_unico > 0 para evitar división por cero
                elif stock_restante_final_unico <= stock_inicial_unico * 0.2:
                    alerta_unico = "advertencia"  # Amarillo
                # Si no se requiere cantidad total (total_requerido_unico == 0), el stock es suficiente (verde)
                elif stock_restante_final_unico >= 0 and total_requerido_unico == 0:
                    alerta_unico = "ok"
                else:
                    alerta_unico = "ok"  # Verde

                component_alerts[componente_codigo_unico] = alerta_unico

            # --- Obtener descripciones para todos los componentes únicos y PTs eficientemente ---
            component_descriptions = {}
            if unique_component_codes_needed:
                component_desc_cursor = conn.execute(
                    f"SELECT pieza_codigo, descripcion FROM pp_tiempos WHERE pieza_codigo IN ({','.join(['?'] * len(unique_component_codes_needed))})",
                    list(unique_component_codes_needed)
                )
                for row in component_desc_cursor.fetchall():
                    component_descriptions[row['pieza_codigo']] = row['descripcion']

            pt_descriptions = {}
            unique_pt_codes_list = list(unique_pt_codes_in_plan)  # Usamos el set de códigos de PTs del plan
            if unique_pt_codes_list:
                # Suponiendo que tienes una tabla pt_descripciones con pt_codigo y descripcion_pt
                pt_desc_cursor = conn.execute(
                    f"SELECT pt_codigo, descripcion_pt FROM pt_descripciones WHERE pt_codigo IN ({','.join(['?'] * len(unique_pt_codes_list))})",
                    unique_pt_codes_list
                )
                for row in pt_desc_cursor.fetchall():
                    pt_descriptions[row['pt_codigo']] = row['descripcion_pt']

            # --- Paso 4: Recopilar información de PTs relacionados para cada componente único ---
            related_pts_info: dict[str, List[RelatedPT]] = {}
            for componente_codigo_unico in unique_component_codes_needed:
                related_pts_info[componente_codigo_unico] = []
                
                # Obtener todos los PTs únicos que usan este componente
                for pt_code in pt_planned_quantities:
                    # Verificar si el PT usa el componente
                    component_cursor = conn.execute(
                        "SELECT cantidad FROM pt_componentes WHERE pt_codigo = ? AND pieza_codigo = ?",
                        (pt_code, componente_codigo_unico)
                    ).fetchone()
                    
                    if component_cursor:
                        cantidad_por_pt = float(component_cursor[0])
                        total_pt_planificado = pt_planned_quantities[pt_code]
                        total_consumido = cantidad_por_pt * total_pt_planificado
                        
                        related_pts_info[componente_codigo_unico].append(RelatedPT(
                            pt_codigo=pt_code,
                            pt_descripcion=pt_descriptions.get(pt_code, "Descripción no encontrada"),
                            cantidad_por_pt=cantidad_por_pt,
                            total_consumido_por_pt=total_consumido
                        ))

            # --- Paso 5: Construir respuesta ---
            consumo_componentes: List[ComponenteConsumo] = []

            for item_plan_detalle in all_pt_codes_in_plan_items:
                pt_codigo_detalle = item_plan_detalle.pt_codigo
                pt_descripcion_detalle = pt_descriptions.get(pt_codigo_detalle, "Descripción no encontrada")  # Nombre corregido

                componentes_pt_detalle = conn.execute(
                    "SELECT pieza_codigo, cantidad FROM pt_componentes WHERE pt_codigo = ?",
                    (pt_codigo_detalle,)
                ).fetchall()

                for componente_info_detalle in componentes_pt_detalle:
                    pieza_codigo_detalle = componente_info_detalle['pieza_codigo']
                    # Crear instancia CON NOMBRES DE CAMPOS CORRECTOS
                    consumo_componentes.append(ComponenteConsumo(
                        componente_codigo=pieza_codigo_detalle,
                        componente_descripcion=component_descriptions.get(pieza_codigo_detalle, "Descripción no encontrada"),
                        pt_codigo=pt_codigo_detalle,
                        pt_descripcion=pt_descripcion_detalle,  # Campo renombrado
                        cantidad_por_pt=float(componente_info_detalle['cantidad']),
                        cantidad_total_requerida_este_pt=float(componente_info_detalle['cantidad']) * item_plan_detalle.cantidad,
                        stock_actual_inicial=initial_stock_levels.get(pieza_codigo_detalle, 0.0),
                        stock_restante_final=final_stock_levels.get(pieza_codigo_detalle, 0.0),
                        alerta=component_alerts.get(pieza_codigo_detalle, "ok"),
                        related_pts=related_pts_info.get(pieza_codigo_detalle, [])
                    ))

            print("Cálculo de consumo de componentes completado correctamente")
            return consumo_componentes

    except sqlite3.Error as e:
        print(f"Error de base de datos al calcular consumo de PT: {e}")
        # Considera no exponer detalles de error de DB directamente al cliente por seguridad
        raise HTTPException(status_code=500, detail="Error interno del servidor al calcular consumo.")
    except Exception as e:
        print(f"Error general al calcular consumo de PT: {e}")
        # Considera no exponer detalles de error generales directamente al cliente
        raise HTTPException(status_code=500, detail="Error interno del servidor al calcular consumo.")
# ======== LÓGICA DE ALERTAS ========


# Endpoint para eliminar stock de componentes
@app.delete("/inventario/eliminar-stock-componentes")
async def eliminar_stock_componentes(confirmacion: str):
    CODIGO_CONFIRMACION = "CONFIRMAR"  # Código de seguridad
    if confirmacion != CODIGO_CONFIRMACION:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Código de confirmación inválido"
        )
    
    try:
        with get_db() as conn:
            conn.execute("DELETE FROM stock_actual")
            conn.commit()
        return {"message": "Stock de componentes eliminado correctamente"}
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Error al eliminar stock: {str(e)}"
        )

# Endpoint para eliminar PTs (corregido)
@app.delete("/inventario/eliminar-pt")
async def eliminar_pt(confirmacion: str):
    CODIGO_CONFIRMACION = "CONFIRMAR"
    if confirmacion != CODIGO_CONFIRMACION:
        raise HTTPException(status_code=400, detail="Código inválido")
    
    try:
        with get_db() as conn:
            # Eliminar todas las tablas relacionadas con PTs
            conn.execute("DELETE FROM stock_Actual_pts")   # <- Añadido
            conn.commit()
        return {"message": "PTs y su stock eliminados correctamente"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

from fastapi import Query
# Endpoint para eliminar historial
@app.delete("/inventario/eliminar-historial")
async def eliminar_historial(confirmacion: str = Query(...)):
    CODIGO_CONFIRMACION = "CONFIRMAR"
    if confirmacion != CODIGO_CONFIRMACION:
        raise HTTPException(status_code=400, detail="Código inválido")
    
    try:
        with get_db() as conn:
            # Eliminar movimientos de componentes y PTs
            conn.execute("DELETE FROM movimientos_piezas")
            conn.execute("DELETE FROM movimientos_pts")  # <- Añadido
            conn.commit()
        return {"message": "Historial completo eliminado"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# Modelo Pydantic para la solicitud de cálculo de piezas plásticas
class CalculoPiezasRequest(BaseModel):
    pt_demandas: Dict[str, int]  # Demanda de cada Producto Terminado (PT)
    pt_ciclo_tiempos: Dict[str, float] = {}  # Tiempo de ciclo promedio de cada PT en segundos (opcional)
    turno_horas: float = 7.5  # Duración del turno en horas (por defecto 7.5)

# Modelo Pydantic para la respuesta de cálculo de piezas plásticas
class CalculoPiezasResponse(BaseModel):
    piezas_plasticas_necesarias: Dict[str, int]  # Piezas plásticas necesarias por tipo (sin considerar stock ni en curso)
    stock_actual_plasticas: Dict[str, int] = {}  # Stock actual de cada pieza plástica
    piezas_plasticas_en_curso: Dict[str, int] = {}  # Piezas plásticas actualmente en curso de inyección
    piezas_plasticas_a_inyectar: Dict[str, int] = {}  # Piezas plásticas que realmente se necesitan inyectar (después de stock y en curso)
    maquinas_sugeridas: Dict[str, List[str]]  # Máquinas sugeridas por pieza plástica
    tiempo_estimado_inyeccion: Dict[str, float]  # Tiempo estimado de inyección por pieza plástica (en horas)
    turnos_estimados_inyeccion: Dict[str, float] = {}  # Número estimado de turnos de inyección requeridos por pieza
    mensajes: List[str] = []  # Mensajes informativos o de advertencia
    pt_ensamblados_estimados: Dict[str, int] = {}  # Estimación de PTs ensamblados por turno

@app.post("/calculo_piezas_plasticas")
def calculo_piezas_plasticas_endpoint(request: CalculoPiezasRequest):
    """
    Calcula las piezas plásticas necesarias usando datos reales de la base de datos,
    considerando el stock actual y las piezas en curso de inyección,
    e informa sobre el tiempo de inyección en relación con los turnos.
    """
    response = CalculoPiezasResponse()

    # Obtener mapeo PT-piezas desde DB
    with get_db() as conn:
        # Cargar componentes de todos los PTs
        df_components = pd.read_sql(
            "SELECT pt_codigo, pieza_codigo, cantidad FROM pt_componentes",
            conn
        )
        # Convertir a diccionario anidado: {PT: {pieza: cantidad}}
        pt_piezas_mapping = df_components.groupby('pt_codigo').apply(
            lambda x: x.set_index('pieza_codigo')['cantidad'].to_dict()
        ).to_dict()

        # Cargar tiempos de ciclo de piezas
        df_tiempos = pd.read_sql(
            "SELECT pieza_codigo, tiempo_ciclo FROM pp_tiempos",
            conn
        )
        tiempos_ciclo_mapping = df_tiempos.set_index('pieza_codigo')['tiempo_ciclo'].to_dict()

        # Obtener stock actual de piezas plásticas
        df_stock_actual = pd.read_sql("SELECT codigo_pieza, cantidad FROM stock_actual", conn)
        stock_actual_mapping = df_stock_actual.set_index('codigo_pieza')['cantidad'].to_dict()

        # Obtener piezas actualmente en curso de inyección
        df_inyeccion_en_curso = pd.read_sql("SELECT pieza_codigo, cantidad_en_curso FROM inyeccion_en_curso", conn)
        inyeccion_en_curso_mapping = df_inyeccion_en_curso.set_index('pieza_codigo')['cantidad_en_curso'].to_dict()

    maquinas_disponibles = obtener_maquinas_disponibles()

    piezas_plasticas_necesarias_totales = {}  # Para almacenar la necesidad total sin considerar stock ni en curso

    for codigo_pt, demanda_pt in request.pt_demandas.items():
        if codigo_pt not in pt_piezas_mapping:
            response.mensajes.append(f"Advertencia: PT '{codigo_pt}' no encontrado en la base de datos")
            continue

        piezas_plasticas_pt = pt_piezas_mapping[codigo_pt]

        # Lógica de cálculo de producción
        tiempo_ciclo_pt_segundos = request.pt_ciclo_tiempos.get(codigo_pt)

        if tiempo_ciclo_pt_segundos is None or tiempo_ciclo_pt_segundos <= 0:
            response.mensajes.append(f"Advertencia: No se proporcionó TC válido para {codigo_pt}")
            pt_ensamblados_en_turno = demanda_pt
        else:
            pts_por_hora = 3600 / tiempo_ciclo_pt_segundos
            pt_ensamblados_en_turno = int(pts_por_hora * request.turno_horas)
            pt_ensamblados_en_turno = min(pt_ensamblados_en_turno, demanda_pt)
            response.pt_ensamblados_estimados[codigo_pt] = pt_ensamblados_en_turno

        # Calcular necesidades de piezas (sin considerar stock ni en curso aún)
        for pieza, cantidad_por_pt in piezas_plasticas_pt.items():
            cantidad_total = cantidad_por_pt * pt_ensamblados_en_turno
            piezas_plasticas_necesarias_totales[pieza] = piezas_plasticas_necesarias_totales.get(pieza, 0) + cantidad_total

    response.piezas_plasticas_necesarias = piezas_plasticas_necesarias_totales
    response.stock_actual_plasticas = stock_actual_mapping
    response.piezas_plasticas_en_curso = inyeccion_en_curso_mapping

    # Calcular la cantidad a inyectar considerando el stock actual y las piezas en curso
    for pieza, cantidad_necesaria in response.piezas_plasticas_necesarias.items():
        stock_actual = response.stock_actual_plasticas.get(pieza, 0)
        cantidad_en_curso = response.piezas_plasticas_en_curso.get(pieza, 0)
        cantidad_a_inyectar = max(0, cantidad_necesaria - stock_actual - cantidad_en_curso)
        response.piezas_plasticas_a_inyectar[pieza] = cantidad_a_inyectar

    # Calcular tiempos de inyección basados en la cantidad a inyectar
    response.tiempo_estimado_inyeccion = {}
    turno_inyeccion_horas = 7.5  # Asumimos la misma duración que el turno de ensamble
    response.turnos_estimados_inyeccion = {}

    for pieza, cantidad in response.piezas_plasticas_a_inyectar.items():
        tiempo_ciclo = tiempos_ciclo_mapping.get(pieza)

        if not tiempo_ciclo:
            tiempo_ciclo = 30  # Valor por defecto si no existe
            response.mensajes.append(f"Advertencia: Tiempo ciclo no encontrado para {pieza} - usando 30 segundos")

        tiempo_total_horas = (tiempo_ciclo * cantidad) / 3600
        response.tiempo_estimado_inyeccion[pieza] = round(tiempo_total_horas, 2)

        # Calcular el número de turnos de inyección necesarios
        if turno_inyeccion_horas > 0 and cantidad > 0:
            turnos_necesarios = tiempo_total_horas / turno_inyeccion_horas
            response.turnos_estimados_inyeccion[pieza] = round(turnos_necesarios, 2)
        else:
            response.turnos_estimados_inyeccion[pieza] = 0

    # Sugerir máquinas disponibles para cada pieza
    response.maquinas_sugeridas = {
        pieza: maquinas_disponibles
        for pieza in response.piezas_plasticas_a_inyectar if response.piezas_plasticas_a_inyectar[pieza] > 0
    }

    return replace_nan(response.dict())
# ---------------------------------------------------------------------
#  ENDPOINT /inventario/plan-totales  (totales en RAM)
# ---------------------------------------------------------------------
from typing import List, Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import unicodedata, re


MESES = ["enero","febrero","marzo","abril","mayo","junio",
         "julio","agosto","septiembre","octubre","noviembre","diciembre"]

# clave interna          → etiqueta mostrada
FAMILIAS_CANON = {
    "VENTILACION": "VENTILACIÓN",
    "LICUADORAS" : "LICUADORAS",
    "CAFETERA"   : "CAFETERA"
}
CANON_ORDER = list(FAMILIAS_CANON.keys())

def canon(raw: str) -> str:
    """Normaliza a clave interna (quitar acentos/espacios, singularizar)."""
    if not raw: return ""
    # quitar acentos
    s = unicodedata.normalize("NFKD", raw).encode("ascii", "ignore").decode()
    s = re.sub(r"\s+", "", s).upper()      # quitar espacios y mayúsculas
    # singularizar  (VENTILACIONES → VENTILACION, CAFETERAS → CAFETERA)
    if s.endswith("ES") and s[:-2] in FAMILIAS_CANON:
        s = s[:-2]
    elif s.endswith("S") and s[:-1] in FAMILIAS_CANON:
        s = s[:-1]
    return s

# ------------------------- Pydantic -------------------------
class PlanMensual(BaseModel):
    familia: str; code: str; name: Optional[str] = None
    enero: float = 0;  febrero: float = 0;  marzo: float = 0
    abril: float = 0;  mayo: float = 0;     junio: float = 0
    julio: float = 0;  agosto: float = 0;   septiembre: float = 0
    octubre: float = 0; noviembre: float = 0; diciembre: float = 0

class PlanMensualBulk(BaseModel):
    planes: List[PlanMensual]

# ------------------------- Endpoint -------------------------
@app.post("/inventario/plan-totales")
async def calcular_totales_plan(plan_bulk: PlanMensualBulk):
    try:
        tot_mes  = {m: 0.0 for m in MESES}
        tot_glob = 0.0

        fam_dict = {k: {m: 0.0 for m in MESES} for k in CANON_ORDER}

        for p in plan_bulk.planes:
            key = canon(p.familia)
            if key not in fam_dict:
                fam_dict[key] = {m: 0.0 for m in MESES}
            for m in MESES:
                v = getattr(p, m)
                fam_dict[key][m] += v
                tot_mes[m]       += v
                tot_glob         += v

        # orden final: primero oficiales, luego extras alfabéticos
        familias_out = []
        for k in CANON_ORDER + sorted(set(fam_dict) - set(CANON_ORDER)):
            d = fam_dict[k]
            familias_out.append({
                "familia"      : FAMILIAS_CANON.get(k, k),
                **d,
                "total_familia": sum(d.values())
            })

        return {
            "familias": familias_out,
            "totales_meses": {**tot_mes, "total_global": tot_glob}
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# ---------------------------------------------------------------------
#  CÁLCULO DE CONSUMO PLÁSTICO + horas × tonelaje + balance por tonelaje
# ---------------------------------------------------------------------
# ---------- función de agrupación de tonelajes -----------------------
# 650  → 650
# 400 / 480 → 480
# 250 / 320 → 320
# 200  → 200
# 160 / 130 / ≤100 → 160
def agrupar_tn(tn: float | int) -> int:
    if tn >= 600: return 650
    if tn >= 400: return 480
    if tn >= 250: return 320
    if tn >= 180: return 200
    return 160

# --------------------------------------------------------------------
@app.post("/inventario/consumo-plastico")
async def consumo_plastico(payload: dict = Body(...)):
    # -- des-serializa el cuerpo -------------------------------------
    try:
        plan_bulk = PlanMensualBulk(planes=payload.get("planes", []))
        dias_habiles = payload.get("dias_habiles", {}) or {}
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Payload inválido: {e}")

    if not plan_bulk.planes:
        return {"detalles": [], "resumen": [], "horas_tonelaje": [], "maq_tonelaje": [], "personal": [], "personal_resumen": []}

    try:
        # ---------- 1) plan_qty {PT:{mes:qty}} -------------------------
        plan_qty = defaultdict(lambda: {m: 0 for m in MESES})
        for p in plan_bulk.planes:
            pt = p.code.strip().upper()
            for m in MESES:
                plan_qty[pt][m] += getattr(p, m)

        # ---------- 2) catálogos BD -----------------------------------
        conn = sqlite3.connect("produccion.db")
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()

        # ↳ descripciones PT y componentes
        pt_desc = {r["pt_codigo"]: r["descripcion_pt"]
                   for r in cur.execute("SELECT pt_codigo, descripcion_pt FROM pt_descripciones")}
        cmp_desc_map = {r["pieza_codigo"]: r["descripcion"]
                        for r in cur.execute("SELECT pieza_codigo, descripcion FROM pp_tiempos")}

        # ↳ catálogo moldes
        molde_info = {r["molde"]: dict(desc=r["descripcion"], pc_h=r["pc_hora"], ton=r["tonelaje"])
                      for r in cur.execute("SELECT molde, descripcion, pc_hora, tonelaje FROM moldes")}

        # ↳ piezas y DL por PT
        pt_info = {r["code"].upper(): {"piezas": r["piezas"] or 0, "dl": r["dl"] or 0}
                   for r in cur.execute("SELECT code, piezas, dl FROM pt_tc")}

        # ↳ personal fijo y procesos adicionales
        row_fijo = cur.execute(
            "SELECT SUM(personal_fijo) AS fijo, SUM(procesos_adicionales) AS addi "
            "FROM personal"
        ).fetchone()
        PERSONAL_FIJO = row_fijo["fijo"] or 0
        PROC_ADICIONALES = row_fijo["addi"] or 0

        # ↳ máquinas por tonelaje
        maq_cluster = defaultdict(int)
        for r in cur.execute("SELECT tn FROM tn_maq WHERE tn IS NOT NULL"):
            maq_cluster[agrupar_tn(r["tn"])] += 1

        # ---------- 3) cálculos -----------------------------------------
        detalles, personal_rows = [], []
        resumen_tmp = defaultdict(lambda: defaultdict(float))
        horas_ton = defaultdict(lambda: defaultdict(float))

        for pt, meses in plan_qty.items():
            comp_rows = cur.execute("""
                SELECT pieza_codigo, cantidad, molde
                FROM pt_componentes
                WHERE pt_codigo=? AND tipo='Plastic parts'
            """, (pt,)).fetchall()

            for row in comp_rows:
                cmp_code, piezas_x_pt = row["pieza_codigo"], row["cantidad"]
                molde_code = row["molde"] or ""
                info_m = molde_info.get(molde_code, {})
                pch, ton = info_m.get("pc_h"), info_m.get("ton")
                cmp_desc = cmp_desc_map.get(cmp_code, "")
                molde_desc = info_m.get("desc", "")

                for mes, qty_pt_mes in meses.items():
                    if qty_pt_mes == 0:
                        continue
                    total_cmp = qty_pt_mes * piezas_x_pt
                    horas_req = total_cmp / pch if pch else None

                    detalles.append({
                        "mes": mes.capitalize(), "pt_codigo": pt, "pt_desc": pt_desc.get(pt, ""),
                        "pieza_codigo": cmp_code, "cmp_desc": cmp_desc,
                        "molde": molde_code, "molde_desc": molde_desc,
                        "pc_hora": pch, "cantidad": total_cmp, "horas": horas_req
                    })
                    resumen_tmp[mes][(cmp_code, molde_code)] += total_cmp
                    if horas_req and ton:
                        horas_ton[mes.capitalize()][agrupar_tn(ton)] += horas_req

            # --- personal por PT / mes ----------------------------------
            info_pt = pt_info.get(pt, {"piezas": 0, "dl": 0})
            piezas, dl = info_pt["piezas"], info_pt["dl"]

            for mes, qty_pt_mes in meses.items():
                if qty_pt_mes == 0:
                    continue
                dias_mes = dias_habiles.get(mes.lower(), 0) or 0
                propor = ((qty_pt_mes / piezas) / (dias_mes * 7.5) * dl
                          if piezas and dias_mes and dl else None)
                personal_rows.append({
                    "mes": mes.capitalize(), "pt_codigo": pt, "pt_desc": pt_desc.get(pt, ""),
                    "cantidad": qty_pt_mes, "piezas": piezas, "dl": dl,
                    "dias_hab": dias_mes, "proporcion": propor
                })

        conn.close()

        # ---------- 4) resumen por componente ---------------------------
        resumen = []
        for mes in MESES:
            for (cmp_code, molde_code), qty in resumen_tmp[mes].items():
                info = molde_info.get(molde_code, {})
                pch = info.get("pc_h")
                resumen.append({
                    "mes": mes.capitalize(), "pieza_codigo": cmp_code,
                    "cmp_desc": cmp_desc_map.get(cmp_code, ""),
                    "molde": molde_code, "molde_desc": info.get("desc", ""),
                    "pc_hora": pch, "cantidad": qty,
                    "horas": qty / pch if pch else None
                })

        # ---------- 5) horas × tonelaje y máquinas ---------------------
        horas_tonelaje = [{"mes": m, "tonelaje": tn, "horas": hrs}
                          for m, d in horas_ton.items() for tn, hrs in d.items()]
        maq_tonelaje = [{"tonelaje": tn, "maquinas": n} for tn, n in maq_cluster.items()]

        # ---------- 6) resumen mensual de personal ---------------------
        fte_mes = defaultdict(float)
        for r in personal_rows:
            if r["proporcion"]:
                fte_mes[r["mes"]] += r["proporcion"]

        rot, aus, efi, noc = 0.01, 0.07, 0.05, 0.05
        personal_resumen = []
        for mes in MESES:
            m = mes.capitalize()
            base = fte_mes[m]
            if not base and m not in fte_mes:
                continue
            rot_v = base * rot
            aus_v = base * aus
            efi_v = base * efi
            noc_v = base * noc
            var_total = base + rot_v + aus_v + efi_v + noc_v
            total_final = math.ceil(var_total + PERSONAL_FIJO + PROC_ADICIONALES)
            personal_resumen.append({
                "mes": m, "fte_base": round(base, 2), "rotacion": round(rot_v, 2),
                "ausentismo": round(aus_v, 2), "eficiencia": round(efi_v, 2),
                "no_calidad": round(noc_v, 2), "var_total": round(var_total, 2),
                "fijo": PERSONAL_FIJO, "proc_add": PROC_ADICIONALES,
                "total": total_final
            })

        # ---------- 7) ordenar y devolver ------------------------------
        detalles.sort(key=lambda r: (MESES.index(r["mes"].lower()), r["pieza_codigo"], r["pt_codigo"]))
        resumen.sort(key=lambda r: (MESES.index(r["mes"].lower()), r["pieza_codigo"], r["molde"]))
        horas_tonelaje.sort(key=lambda r: (MESES.index(r["mes"].lower()), r["tonelaje"]))
        maq_tonelaje.sort(key=lambda r: r["tonelaje"])
        personal_rows.sort(key=lambda r: (MESES.index(r["mes"].lower()), r["pt_codigo"]))

        return {
            "detalles": detalles,
            "resumen": resumen,
            "horas_tonelaje": horas_tonelaje,
            "maq_tonelaje": maq_tonelaje,
            "personal": personal_rows,
            "personal_resumen": personal_resumen
        }

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
       
############################################
# Asistente IA GPT - Versión HÍBRIDA (Lo mejor de ambos)
# Combina: Robustez tipo ChatGPT (Responses stateful) + Features tuyos (SQL seguro + tools)
############################################

from fastapi import FastAPI
from pydantic import BaseModel
import os
from openai import OpenAI
import sqlite3
import pandas as pd
import json
from datetime import datetime, timedelta
from typing import Dict, List, Any, Optional, Tuple
import re
from zoneinfo import ZoneInfo

# -------- OpenAI --------
client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY"))
DATABASE_URL = os.environ.get("DATABASE_URL", "produccion.db")

# -------- TZ (Planta) --------
TZ = ZoneInfo(os.environ.get("APP_TZ", "America/Mexico_City"))

def now_local() -> datetime:
    return datetime.now(TZ)

def today_local_str() -> str:
    return now_local().strftime("%Y-%m-%d")


# -------- Request Model --------
class AsistenteRequest(BaseModel):
    pregunta: str
    session_id: Optional[str] = "default"


# ============================================================
# MEMORIA MEJORADA (de tu código) + estado Responses (prev_response_id)
# ============================================================
class SmartContext:
    """
    Memoria inteligente:
    - 10 turnos por sesión
    - Detecta y guarda nombre del usuario
    - Soporta múltiples sesiones
    - Guarda last_response_id (Responses stateful) para experiencia "tipo ChatGPT"
    """
    def __init__(self, max_turns: int = 10):
        self.max_turns = max_turns
        self.sessions: Dict[str, Dict] = {}

    def _get_session(self, session_id: str) -> Dict:
        if session_id not in self.sessions:
            self.sessions[session_id] = {
                "history": [],
                "user_name": None,
                "last_response_id": None,  # <-- Responses API
                "last_molde_id": None,
                "last_codigo": None,
                "last_maq": None,

            }
        return self.sessions[session_id]

    def add(self, session_id: str, pregunta: str, respuesta: str):
        session = self._get_session(session_id)

        # Detectar nombre del usuario (simple)
        if not session["user_name"]:
            name_match = re.search(r"(?:soy|me llamo|mi nombre es)\s+(\w+)", (pregunta or "").lower())
            if name_match:
                session["user_name"] = name_match.group(1).capitalize()

        session["history"].append({
            "pregunta": pregunta,
            "respuesta": respuesta
        })

        if len(session["history"]) > self.max_turns:
            session["history"] = session["history"][-self.max_turns:]

    def get_messages(self, session_id: str) -> List[Dict]:
        """
        Historial en formato role/content (por si necesitas fallback stateless).
        """
        session = self._get_session(session_id)
        messages = []
        for h in session["history"]:
            messages.append({"role": "user", "content": h["pregunta"]})
            messages.append({"role": "assistant", "content": h["respuesta"]})
        return messages

    def get_user_name(self, session_id: str) -> Optional[str]:
        return self._get_session(session_id).get("user_name")

    def get_last_response_id(self, session_id: str) -> Optional[str]:
        return self._get_session(session_id).get("last_response_id")

    def set_last_response_id(self, session_id: str, rid: Optional[str]):
        self._get_session(session_id)["last_response_id"] = rid
    
    def get_last_entities(self, session_id: str) -> Dict[str, Any]:
        s = self._get_session(session_id)
        return {
            "molde_id": s.get("last_molde_id"),
            "codigo": s.get("last_codigo"),
            "maq": s.get("last_maq"),
        }

    def set_last_entities(self, session_id: str, *, molde_id=None, codigo=None, maq=None):
        s = self._get_session(session_id)

        if molde_id and str(molde_id).strip():
            s["last_molde_id"] = str(molde_id).upper()

        if codigo and str(codigo).strip():
            c = str(codigo).upper()
            # opcional: valida patrón real de código (si aplica)
            if CODIGO_RE.fullmatch(c):
                s["last_codigo"] = c

        if maq is not None:
            try:
                m = int(maq)
                if m > 0:
                    s["last_maq"] = m
            except:
                pass


# ============================================================
# ONTOLOGÍA / SEMÁNTICA
# ============================================================
SEMANTICA: Dict[str, Any] = {
    "tables": {
        "produccion": {
            "dims": [
                "FECHA", "CODIGO", "MOLDE", "MAQ", "CAVIDAD", "[DESCRIPCIÓN]",
                "NOMBRE COMPLETO", "WEEK", "CAT"
            ],
            "measures": {
                "ok": "SUM(OK)",
                "nok": "SUM(NOK)",
                "scrap_pct": "100.0*SUM(NOK)/NULLIF(SUM(OK)+SUM(NOK),0)",
                "oee_pct": "100.0*AVG(OEE)",
                "eficiencia": "AVG(Eficiencia)",
                "total_piezas": "SUM(OK)+SUM(NOK)",
                "scrap_abs": "SUM(NOK)"
            }
        },
        "moldes": {
            "dims": ["molde", "descripcion", "tonelaje", "tc", "cavidades", "pc_hora"],
            "measures": {}
        },
        "tn_maq": {"dims": ["maq", "tn"], "measures": {}},
        "pt_componentes": {
            "dims": ["pt_codigo", "pieza_codigo", "tipo", "molde"],
            "measures": {"cantidad": "SUM(cantidad)"}
        }
    },
    "dates": {
        "month_fmt": "strftime('%Y-%m', FECHA) = '{YYYY}-{MM}'",
        "year_fmt": "strftime('%Y', FECHA) = '{YYYY}'",
        "day_fmt": "DATE(FECHA) = '{YYYY}-{MM}-{DD}'",
        "range_fmt": "DATE(FECHA) BETWEEN '{START}' AND '{END}'"
    },
    "limits": {"default_limit": 50, "max_limit": 200}
}

ALLOWED_TABLES = {"produccion", "moldes", "tn_maq", "pt_componentes"}
ALLOWED_COLUMNS = {
    "produccion": {
        "WEEK", "FECHA", "X", "MAQ", "N CTRL", "NOMBRE COMPLETO", "CODIGO", "[DESCRIPCIÓN]", "MOLDE",
        "CAVIDAD", "OK", "TC REAL", "NOK", "PLASTA", "T PARO 1", "CODIGO PARO 1", "TIEMPO DISPONIBLE",
        "T PARO 2", "CODIGO PARO 2", "T PARO 3", "CODIGO PARO 3", "T PARO 4", "CODIGO PARO 4", "TIEMPO EFECTIVO",
        "DISPONIB", "Eficiencia", "CALIDAD", "OEE", "OBSERVACIONES", "Fractura A", "Rebaba B", "Incompleta C",
        "Rechupe D", "Rafaga E", "Arranque F", "Deformación G", "Dif Tono H", "Contaminadas I", "Mal retrabajo J",
        "Marca de Botador K", "Rayadas golpe L", "Manchas M", "Vibracion N", "Otros", "CAT", "SEMI 0 / AUTO 1",
        "EFICIENCIA OPERADOR", "MP1", "MP2", "MP3", "CMP1", "CMP2", "CMP3", "Machine"
    },
    "moldes": {"molde", "descripcion", "tonelaje", "tc", "cavidades", "pc_hora"},
    "tn_maq": {"maq", "tn"},
    "pt_componentes": {"pt_codigo", "pieza_codigo", "tipo", "cantidad", "molde"}
}


# ============================================================
# FUNCIONES DE FECHA
# ============================================================
RELATIVE_ALL = {"todo", "historico", "histórico", "desde_inicio", "desde el inicio", "completo", "all"}
YEAR_YYYY_RE = re.compile(r"^20\d{2}$")

def _is_blank(v: Any) -> bool:
    if v is None:
        return True
    if isinstance(v, str) and v.strip() == "":
        return True
    return False

def _date_range_has_2(dr: Any) -> bool:
    return isinstance(dr, list) and len(dr) == 2 and (not _is_blank(dr[0])) and (not _is_blank(dr[1]))

def clean_empty_date_filters(f: Dict) -> Dict:
    """
    Limpia month/year/day/date_range/relative cuando vengan vacíos.
    Además normaliza date_range si aplica.
    """
    f = dict(f or {})

    # month / year / day vacíos => elimínalos
    for k in ("month", "year", "day"):
        if k in f and _is_blank(f.get(k)):
            f.pop(k, None)

    # ultimos_n_meses vacío => elimínalo
    if "ultimos_n_meses" in f and (f.get("ultimos_n_meses") is None or f.get("ultimos_n_meses") == ""):
        f.pop("ultimos_n_meses", None)

    # date_range inválido/vacío => elimínalo, si válido => normaliza y ordena
    if "date_range" in f:
        if not _date_range_has_2(f.get("date_range")):
            f.pop("date_range", None)
        else:
            dr = normalize_date_range_value(f["date_range"])
            if not dr:
                f.pop("date_range", None)
            else:
                f["date_range"] = dr

    # relative vacío => elimínalo
    if "relative" in f and _is_blank(f.get("relative")):
        f.pop("relative", None)

    return f

def has_real_date_filter(f: Dict) -> bool:
    """
    True si hay un filtro de fecha REAL (no llaves vacías).
    """
    f = f or {}
    if _date_range_has_2(f.get("date_range")):
        return True
    if not _is_blank(f.get("day")):
        return True
    if not _is_blank(f.get("month")):
        return True
    if not _is_blank(f.get("year")):
        return True
    if not _is_blank(f.get("relative")):
        return True
    if f.get("ultimos_n_meses") is not None:
        return True
    return False

def clean_filters(f: Dict) -> Dict:
    """
    Limpia filtros vacíos o inválidos (fecha + entidades + máquina(s)).
    Esto evita: MAQ=0, MAQ IN (), CODIGO='', month='' etc.
    """
    f = dict(f or {})

    # Limpia fechas (tu función actual)
    f = clean_empty_date_filters(f)

    # Limpia strings vacíos
    for k in ("molde", "codigo"):
        if k in f and _is_blank(f.get(k)):
            f.pop(k, None)

    # maquina: debe ser int > 0
    if "maquina" in f:
        try:
            m = int(f["maquina"])
            if m <= 0:
                f.pop("maquina", None)
            else:
                f["maquina"] = m
        except:
            f.pop("maquina", None)

    # maquinas: lista no vacía de int > 0
    if "maquinas" in f:
        if not isinstance(f["maquinas"], list):
            f.pop("maquinas", None)
        else:
            ids = []
            for x in f["maquinas"]:
                try:
                    xi = int(x)
                    if xi > 0:
                        ids.append(xi)
                except:
                    pass
            ids = sorted(set(ids))
            if ids:
                f["maquinas"] = ids
            else:
                f.pop("maquinas", None)

    return f

def enforce_user_driven_filters(f: Dict, *, user_asked_codigo: bool, user_asked_maquina: bool) -> Dict:
    """
    Solo acepta codigo/maquina(s) si el usuario lo pidió explícitamente.
    Evita que el modelo invente valores como CODIGO=".*" o MAQ=1.
    """
    f = dict(f or {})

    # CODIGO solo si el usuario lo dio
    if not user_asked_codigo:
        f.pop("codigo", None)
    else:
        c = str(f.get("codigo") or "").strip()
        # si trae comodines/regex, no es un "código exacto"
        if (not c) or REGEX_META.search(c):
            f.pop("codigo", None)

    # MAQ solo si el usuario lo dio
    if not user_asked_maquina:
        f.pop("maquina", None)
        f.pop("maquinas", None)

    return f

def wants_codigos_asociados(text: str) -> bool:
    """Detecta si el usuario quiere ver códigos asociados a un molde."""
    t = (text or "").lower()
    return ("codigo" in t or "código" in t) and any(k in t for k in ["asoci", "match", "relacion", "relación", "corre con", "lista", "usa", "produce"])

def resolve_relative_dates_step(filters: Dict) -> Dict:
    f = dict(filters or {})
    today = now_local().date()

    rel = f.get("relative")
    if rel == "hoy":
        f["day"] = today.strftime("%Y-%m-%d")
        f.pop("relative", None)
    elif rel == "ayer":
        f["day"] = (today - timedelta(days=1)).strftime("%Y-%m-%d")
        f.pop("relative", None)
    elif rel == "ultimo_mes":
        year = today.year if today.month > 1 else today.year - 1
        month = today.month - 1 if today.month > 1 else 12
        f["month"] = f"{year}-{month:02d}"
        f.pop("relative", None)
    elif rel == "ultima_semana":
        start = (today - timedelta(days=7)).strftime("%Y-%m-%d")
        end = today.strftime("%Y-%m-%d")
        f["date_range"] = [start, end]
        f.pop("relative", None)
    elif isinstance(rel, str) and rel.strip().lower() in RELATIVE_ALL:
        # Histórico completo = sin filtro de fecha (borra TODO lo de fechas)
        for k in ("relative", "month", "year", "day", "date_range", "ultimos_n_meses"):
            f.pop(k, None)

    if "ultimos_n_meses" in f:
        n = int(f["ultimos_n_meses"])
        start = (today.replace(day=1) - pd.DateOffset(months=n - 1)).date()
        f["date_range"] = [start.strftime("%Y-%m-%d"), today.strftime("%Y-%m-%d")]
        f.pop("ultimos_n_meses", None)

    return f


def ensure_default_period(filters: Dict) -> Dict:
    """Si no viene ningún filtro de fecha REAL, usamos ultimo_mes por default."""
    f = dict(filters or {})
    f = clean_empty_date_filters(f)

    if not has_real_date_filter(f):
        f["relative"] = "ultimo_mes"
    return f


# ============================================================
# NORMALIZADORES
# ============================================================
CANON_DIM = {
    "molde": "MOLDE", "maquina": "MAQ", "maq": "MAQ", "equipo": "MAQ",
    "codigo": "CODIGO", "pieza": "CODIGO", "componente": "CODIGO",
    "operador": "NOMBRE COMPLETO", "nombre completo": "NOMBRE COMPLETO",
    "descripcion": "[DESCRIPCIÓN]", "week": "WEEK", "semana": "WEEK",
    "cat": "CAT", "categoria": "CAT", "fecha": "FECHA",
}

def norm_dim(x: str) -> str:
    if not x:
        return x
    return CANON_DIM.get(x.strip().lower(), x)

def norm_group_by(items: List[str]) -> List[str]:
    return [norm_dim(it) for it in (items or [])]

def norm_order_by(order_by: List[Dict]) -> List[Dict]:
    if not order_by:
        return []
    return [{"field": norm_dim(ob.get("field", "")), "dir": ob.get("dir", "desc")} for ob in order_by]

def norm_filters(filters: Dict) -> Dict:
    f = dict(filters or {})
    if "maq" in f and "maquina" not in f:
        f["maquina"] = f.pop("maq")
    if "mold" in f and "molde" not in f:
        f["molde"] = f.pop("mold")
    return f


# ============================================================
# SQL SEGURO
# ============================================================
def compile_sql_produccion(kpi: str, filters: Dict, group_by: List[str],
                           join: List[str], order_by: List[Dict], limit: int) -> str:
    sem = SEMANTICA
    limit_default = sem["limits"]["default_limit"]
    limit_max = sem["limits"]["max_limit"]
    limit = min(int(limit or limit_default), limit_max)

    # Default período si no viene (pero ignorando campos vacíos)
    f = ensure_default_period(norm_filters(filters))
    f = resolve_relative_dates_step(f)

    # Limpia otra vez por si resolve_relative_dates_step dejó algo raro
    f = clean_filters(f)

    # ---- Normalización fuerte de fechas ----
    if "month" in f:
        nm = normalize_month_value(f.get("month"))
        if not nm:
            raise ValueError(f"Formato inválido para filters.month: {f.get('month')}. Usa 'YYYY-MM' (ej. 2025-10).")
        f["month"] = nm

    if "day" in f:
        nd = normalize_day_value(f.get("day"))
        if not nd:
            raise ValueError(f"Formato inválido para filters.day: {f.get('day')}. Usa 'YYYY-MM-DD'.")
        f["day"] = nd

    if "date_range" in f:
        dr = normalize_date_range_value(f.get("date_range"))
        if not dr:
            raise ValueError("Formato inválido para filters.date_range. Usa ['YYYY-MM-DD','YYYY-MM-DD'].")
        f["date_range"] = dr

    if "year" in f:
        y = str(f.get("year")).strip()
        if not YEAR_YYYY_RE.fullmatch(y):
            raise ValueError(f"Formato inválido para filters.year: {f.get('year')}. Usa 'YYYY' (ej. 2025).")
        f["year"] = y

    where = []

    if "month" in f:
        yyyy, mm = f["month"].split("-")
        where.append(sem["dates"]["month_fmt"].format(YYYY=yyyy, MM=mm))
    if "year" in f:
        where.append(sem["dates"]["year_fmt"].format(YYYY=f["year"]))
    if "day" in f:
        yyyy, mm, dd = f["day"].split("-")
        where.append(sem["dates"]["day_fmt"].format(YYYY=yyyy, MM=mm, DD=dd))
    if "date_range" in f and isinstance(f["date_range"], list) and len(f["date_range"]) == 2:
        where.append(sem["dates"]["range_fmt"].format(START=f["date_range"][0], END=f["date_range"][1]))

    if "molde" in f:
        molde = str(f["molde"]).replace("'", "''")
        where.append(f"produccion.MOLDE = '{molde}'")
    if "codigo" in f:
        codigo = str(f["codigo"]).replace("'", "''")
        where.append(f"produccion.CODIGO = '{codigo}'")
    if "maquina" in f:
        where.append(f"produccion.MAQ = {int(f['maquina'])}")
    if "maquinas" in f and isinstance(f["maquinas"], list):
        ids = ",".join(str(int(x)) for x in f["maquinas"])
        where.append(f"produccion.MAQ IN ({ids})")

    measures = sem["tables"]["produccion"]["measures"]
    if kpi not in measures:
        raise ValueError(f"KPI no permitido: {kpi}")
    kpi_expr = measures[kpi]

    group_by = norm_group_by(group_by)
    order_by = norm_order_by(order_by)

    base_dims = set(sem["tables"]["produccion"]["dims"]) | set(ALLOWED_COLUMNS["produccion"])
    extra_dims = (
        {"moldes." + c for c in sem["tables"]["moldes"]["dims"]} |
        {"tn_maq." + c for c in sem["tables"]["tn_maq"]["dims"]} |
        {"pt_componentes." + c for c in sem["tables"]["pt_componentes"]["dims"]}
    )

    def safe_id(col: str) -> str:
        if col in base_dims:
            if col == "[DESCRIPCIÓN]":
                return "produccion.[DESCRIPCIÓN]"
            return f"produccion.[{col}]" if " " in col else f"produccion.{col}"
        if col in extra_dims:
            return col
        if "." in col:
            t, c = col.split(".", 1)
            if t not in ALLOWED_TABLES:
                raise ValueError("Tabla no permitida")
            if c not in ALLOWED_COLUMNS.get(t, set()):
                raise ValueError("Columna no permitida")
            return col
        raise ValueError(f"Columna no permitida: {col}")

    select_cols = [safe_id(g) for g in (group_by or [])]
    select_cols.append(f"{kpi_expr} AS {kpi}")

    from_clause = "FROM produccion"

    join_allowed = {"moldes", "tn_maq", "pt_componentes"}
    join = [j for j in (join or []) if isinstance(j, str) and j in join_allowed]

    for j in join:
        if j == "moldes":
            from_clause += " LEFT JOIN moldes ON produccion.MOLDE = moldes.molde"
        elif j == "tn_maq":
            from_clause += " LEFT JOIN tn_maq ON produccion.MAQ = tn_maq.maq"
        elif j == "pt_componentes":
            from_clause += " LEFT JOIN pt_componentes ON produccion.MOLDE = pt_componentes.molde"

    sql = f"SELECT {', '.join(select_cols)} {from_clause} "
    if where:
        sql += "WHERE " + " AND ".join(where) + " "
    if group_by:
        sql += "GROUP BY " + ", ".join(safe_id(g) for g in group_by) + " "
    if order_by:
        ob = order_by[0]
        field = ob["field"]
        order_field = kpi if field == kpi else safe_id(field)
        sql += f"ORDER BY {order_field} {ob.get('dir', 'desc').upper()} "
    sql += f"LIMIT {limit};"

    U = sql.upper()
    if any(word in U for word in ["DROP", "DELETE", "UPDATE", "INSERT", "ALTER"]):
        raise ValueError("Operación SQL no permitida")
    return sql.strip()


# ============================================================
# EXTRACCIÓN (MOLDE/CÓDIGO/MAQ) + FECHAS EN ESPAÑOL
# ============================================================
MOLDE_ID_RE = re.compile(r"\b[A-Z]{3}-[A-Z]{2}-MOL-\d+-?(?=\s|$|[.,;:!?])", re.IGNORECASE)
CODIGO_RE = re.compile(r"\bM\d{8}\b", re.IGNORECASE)
MAQ_RE = re.compile(r"\bmaquina\s*(\d+)\b|\bmaq\s*(\d+)\b|\bmaquina\s*#?\s*(\d+)\b", re.IGNORECASE)
REGEX_META = re.compile(r"[*?[\]().^$|\\]")  # evita cosas tipo .*

DAY_ISO_RE = re.compile(r"\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b")
DATE_RANGE_ISO_RE = re.compile(
    r"\b(20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b"
    r"\s*(?:a|al|hasta|to|–|—|-|→)\s*"
    r"\b(20\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b",
    re.IGNORECASE
)

SPANISH_MONTHS = {
    "enero": "01", "febrero": "02", "marzo": "03", "abril": "04",
    "mayo": "05", "junio": "06", "julio": "07", "agosto": "08",
    "septiembre": "09", "setiembre": "09", "octubre": "10",
    "noviembre": "11", "diciembre": "12",
}

MONTH_ES_RE = re.compile(
    r"\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+(?:de\s+)?(20\d{2})\b",
    re.IGNORECASE
)
MONTH_NUM_RE_1 = re.compile(r"\b(0?[1-9]|1[0-2])[\-/](20\d{2})\b")
MONTH_NUM_RE_2 = re.compile(r"\b(20\d{2})[\-/](0?[1-9]|1[0-2])\b")

def extract_molde_id(text: str) -> Optional[str]:
    m = MOLDE_ID_RE.search(text or "")
    return m.group(0).upper() if m else None

def extract_codigo(text: str) -> Optional[str]:
    m = CODIGO_RE.search(text or "")
    return m.group(0).upper() if m else None

def extract_maq(text: str) -> Optional[int]:
    m = MAQ_RE.search(text or "")
    if not m:
        return None
    for g in m.groups():
        if g:
            try:
                return int(g)
            except:
                return None
    return None

def extract_month_filter(text: str) -> Optional[str]:
    t = (text or "").strip().lower()

    m = MONTH_ES_RE.search(t)
    if m:
        mes = SPANISH_MONTHS.get(m.group(1).lower())
        yy = m.group(2)
        if mes:
            return f"{yy}-{mes}"

    m = MONTH_NUM_RE_1.search(t)
    if m:
        mm = int(m.group(1))
        yy = m.group(2)
        return f"{yy}-{mm:02d}"

    m = MONTH_NUM_RE_2.search(t)
    if m:
        yy = m.group(1)
        mm = int(m.group(2))
        return f"{yy}-{mm:02d}"

    return None

def extract_day_filter(text: str) -> Optional[str]:
    m = DAY_ISO_RE.search(text or "")
    return m.group(0) if m else None

def extract_date_range(text: str) -> Optional[Tuple[str, str]]:
    m = DATE_RANGE_ISO_RE.search(text or "")
    if not m:
        return None
    return (m.group(1), m.group(2))

MONTH_YYYY_MM_RE = re.compile(r"^20\d{2}-(0[1-9]|1[0-2])$")
DAY_YYYY_MM_DD_RE = re.compile(r"^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")

def normalize_month_value(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = str(val).strip().lower()

    # Si viene YYYY-MM-DD, recorta a YYYY-MM
    if DAY_YYYY_MM_DD_RE.fullmatch(s):
        return s[:7]

    # Si ya viene YYYY-MM correcto
    if MONTH_YYYY_MM_RE.fullmatch(s):
        return s

    # Reutiliza tu extractor (soporta "octubre 2025", "10/2025", "2025/10", etc.)
    m = extract_month_filter(s)
    return m

def normalize_day_value(val: Any) -> Optional[str]:
    if val is None:
        return None
    s = str(val).strip()
    return s if DAY_YYYY_MM_DD_RE.fullmatch(s) else None

def normalize_date_range_value(val: Any) -> Optional[List[str]]:
    if not val:
        return None
    if isinstance(val, tuple):
        val = list(val)
    if not (isinstance(val, list) and len(val) == 2):
        return None
    a = normalize_day_value(val[0])
    b = normalize_day_value(val[1])
    if not a or not b:
        return None
    # Ordena por si vienen invertidas
    return [a, b] if a <= b else [b, a]


def wants_all_history(text: str) -> bool:
    t = (text or "").lower()
    return any(k in t for k in [
        "desde el principio", "desde el inicio",
        "histórico completo", "historico completo",
        "todo el histórico", "todo el historico",
        "todo el historial", "completo",
        "hasta la fecha", "a la fecha", "al día", "al dia",
        "desde que existe", "desde que hay registros"
    ])

def wants_molde_info(text: str) -> bool:
    t = (text or "").lower()
    return "molde" in t and any(k in t for k in ["info", "información", "informacion", "ficha", "datos", "detalle", "detalles"])

def wants_metrics(text: str) -> bool:
    t = (text or "").lower()
    return any(k in t for k in ["scrap", "oee", "eficiencia", "rechazo", "defecto", "nok", "rechazadas", "producción", "produccion", "piezas"])


# ============================================================
# TOOLS (FORMATO RESPONSES API)
# ============================================================
TOOLS = [
    {
        "type": "function",
        "name": "get_molde",
        "description": "Obtiene la ficha técnica del molde desde el catálogo. Úsalo cuando pidan info/ficha/datos de un molde específico.",
        "parameters": {
            "type": "object",
            "properties": {
                "molde_id": {"type": "string", "description": "Código del molde, ej: EBA-IN-MOL-158"}
            },
            "required": ["molde_id"],
            "additionalProperties": False
        }
    },
    {
        "type": "function",
        "name": "query_produccion",
        "description": (
            "Consulta métricas de producción (scrap, OEE, eficiencia, piezas). "
            "Si NO se especifica período, usa ÚLTIMO MES por defecto. "
            "Soporta rango real con filters.date_range=['YYYY-MM-DD','YYYY-MM-DD'] y "
            "soporta histórico completo con filters.relative='todo'. "
            "NO uses join a menos que necesites catálogo."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "kpi": {
                    "type": "string",
                    "enum": ["scrap_pct", "oee_pct", "eficiencia", "ok", "nok", "total_piezas", "scrap_abs"],
                    "description": "Métrica: scrap_pct, oee_pct, eficiencia, ok, nok, total_piezas, scrap_abs"
                },
                "filters": {
                    "type": "object",
                    "properties": {
                        "molde": {"type": "string", "minLength": 1},
                        "codigo": {"type": "string", "minLength": 1},
                        "maquina": {"type": "integer", "minimum": 1},
                        "maquinas": {"type": "array", "items": {"type": "integer", "minimum": 1}, "minItems": 1},
                        "month": {"type": "string", "description": "YYYY-MM"},
                        "year": {"type": "string", "description": "YYYY"},
                        "day": {"type": "string", "description": "YYYY-MM-DD"},
                        "date_range": {
                            "type": "array",
                            "items": {"type": "string"},
                            "minItems": 2,
                            "maxItems": 2,
                            "description": "['YYYY-MM-DD','YYYY-MM-DD']"
                        },
                        "relative": {
                            "type": "string",
                            "enum": ["ultimo_mes", "ultima_semana", "hoy", "ayer", "todo"],
                            "description": "Períodos rápidos. 'todo' = sin filtro de fecha (histórico completo)"
                        },
                        "ultimos_n_meses": {"type": "integer", "description": "Ej: 6 = últimos 6 meses"}
                    },
                    "additionalProperties": False
                },
                "group_by": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Agrupar por: MOLDE, MAQ, CODIGO, NOMBRE COMPLETO, WEEK, CAT, FECHA"
                },
                "join": {
                    "type": "array",
                    "items": {"type": "string", "enum": ["moldes", "tn_maq", "pt_componentes"]},
                    "description": "JOINs opcionales. Normalmente NO necesarios."
                },
                "order_by": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "field": {"type": "string"},
                            "dir": {"type": "string", "enum": ["asc", "desc"]}
                        },
                        "required": ["field"],
                        "additionalProperties": False
                    }
                },
                "limit": {"type": "integer", "description": "Máximo resultados (default 50)"}
            },
            "required": ["kpi"],
            "additionalProperties": False
        }
    },
    {
        "type": "function",
        "name": "buscar_molde",
        "description": "Busca moldes por descripción o tonelaje cuando NO se conoce el código exacto.",
        "parameters": {
            "type": "object",
            "properties": {
                "descripcion": {"type": "string", "description": "Texto a buscar en descripción"},
                "tonelaje": {"type": "number", "description": "Tonelaje específico"},
                "tonelaje_min": {"type": "number", "description": "Tonelaje mínimo"},
                "tonelaje_max": {"type": "number", "description": "Tonelaje máximo"}
            },
            "additionalProperties": False
        }
    },
    {
        "type": "function",
        "name": "comparar_moldes",
        "description": "Compara el rendimiento de 2 o más moldes en un período (incluye 'todo' para histórico completo).",
        "parameters": {
            "type": "object",
            "properties": {
                "moldes": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "Lista de códigos de moldes"
                },
                "kpi": {
                    "type": "string",
                    "enum": ["scrap_pct", "oee_pct", "eficiencia", "ok", "nok", "total_piezas"]
                },
                "periodo": {
                    "type": "string",
                    "enum": ["ultimo_mes", "ultima_semana", "hoy", "ayer", "todo"],
                    "description": "Período de comparación (default: ultimo_mes)"
                }
            },
            "required": ["moldes", "kpi"],
            "additionalProperties": False
        }
    },
    {
        "type": "function",
        "name": "list_codigos_por_molde",
        "description": "Lista los códigos (piezas) asociados a un molde específico con sus métricas. Útil cuando preguntan 'qué códigos usa/produce este molde' o 'qué piezas se fabrican con este molde'.",
        "parameters": {
            "type": "object",
            "properties": {
                "molde_id": {"type": "string", "minLength": 1, "description": "Código del molde, ej: EBA-IN-MOL-158"},
                "periodo": {
                    "type": "string",
                    "enum": ["ultimo_mes", "ultima_semana", "todo"],
                    "description": "Período de análisis (default: todo para histórico completo)"
                },
                "maquinas": {"type": "array", "items": {"type": "integer", "minimum": 1}, "minItems": 1, "description": "Filtrar por máquinas específicas (opcional)"}
            },
            "required": ["molde_id"],
            "additionalProperties": False
        }
    }
]


# ============================================================
# CLASE PRINCIPAL DEL ASISTENTE (Responses API stateful)
# ============================================================
class HybridAssistant:
    def __init__(self, db_url: str):
        self.db_url = db_url
        self.context = SmartContext(max_turns=10)

    def execute_sql(self, sql_query: str) -> Dict:
        print(f"[SQL] {sql_query[:160]}...")

        if not os.path.exists(self.db_url):
            return {"success": False, "error": f"BD no encontrada: {self.db_url}"}

        try:
            with sqlite3.connect(self.db_url) as conn:
                conn.execute("PRAGMA journal_mode=WAL")
                df = pd.read_sql_query(sql_query, conn)
                print(f"[SQL] OK - {len(df)} filas")
                return {"success": True, "data": df, "rows": len(df), "query": sql_query}
        except Exception as e:
            print(f"[SQL ERROR] {e}")
            return {"success": False, "error": str(e), "query": sql_query}

    # -------- TOOLS --------
    def tool_get_molde(self, molde_id: str) -> Dict:
        mid = str(molde_id).replace("'", "''").upper()
        sql = f"SELECT molde, descripcion, tonelaje, tc, cavidades, pc_hora FROM moldes WHERE molde = '{mid}' LIMIT 1;"

        res = self.execute_sql(sql)
        if not res["success"]:
            return {"success": False, "error": res["error"]}

        df = res["data"]
        if df.empty:
            return {"success": True, "found": False, "molde_id": mid,
                    "message": f"No encontré el molde {mid}. ¿Quieres que busque por descripción?"}

        return {"success": True, "found": True, "molde": df.iloc[0].to_dict()}

    def tool_buscar_molde(self, descripcion: str = None, tonelaje: float = None,
                          tonelaje_min: float = None, tonelaje_max: float = None) -> Dict:
        conditions = []

        if descripcion:
            desc = descripcion.replace("'", "''")
            conditions.append(f"LOWER(descripcion) LIKE LOWER('%{desc}%')")

        if tonelaje:
            conditions.append(f"tonelaje = {tonelaje}")
        elif tonelaje_min and tonelaje_max:
            conditions.append(f"tonelaje BETWEEN {tonelaje_min} AND {tonelaje_max}")
        elif tonelaje_min:
            conditions.append(f"tonelaje >= {tonelaje_min}")
        elif tonelaje_max:
            conditions.append(f"tonelaje <= {tonelaje_max}")

        where = " AND ".join(conditions) if conditions else "1=1"
        sql = f"SELECT molde, descripcion, tonelaje, tc, cavidades, pc_hora FROM moldes WHERE {where} LIMIT 20;"

        res = self.execute_sql(sql)
        if not res["success"]:
            return {"success": False, "error": res["error"]}

        df = res["data"]
        return {
            "success": True,
            "found": len(df) > 0,
            "count": len(df),
            "moldes": df.to_dict(orient="records")
        }

    def tool_query_produccion(self, payload: Dict) -> Dict:
        # Defensa final: limpiar filtros antes de procesar
        payload = dict(payload or {})
        payload["filters"] = clean_filters(payload.get("filters") or {})
        
        try:
            sql = compile_sql_produccion(
                kpi=payload.get("kpi"),
                filters=payload.get("filters") or {},
                group_by=payload.get("group_by") or [],
                join=payload.get("join") or [],
                order_by=payload.get("order_by") or [],
                limit=payload.get("limit", 50)
            )
        except Exception as e:
            return {"success": False, "error": str(e)}

        res = self.execute_sql(sql)
        if not res["success"]:
            return {"success": False, "error": res["error"], "sql": sql}

        df = res["data"]
        return {
            "success": True,
            "rows": len(df),
            "columns": list(df.columns),
            "data": df.head(20).to_dict(orient="records"),
            "sql": sql
        }

    def tool_comparar_moldes(self, moldes: List[str], kpi: str, periodo: str = "ultimo_mes") -> Dict:
        results = []

        for molde in moldes:
            payload = {
                "kpi": kpi,
                "filters": {"molde": molde, "relative": periodo},
                "group_by": ["MOLDE"]
            }
            res = self.tool_query_produccion(payload)

            if res["success"] and res.get("data"):
                data = res["data"][0]
                data["molde"] = molde
                results.append(data)
            else:
                results.append({"molde": molde, kpi: None, "error": "Sin datos"})

        reverse = kpi not in ["scrap_pct", "scrap_abs", "nok"]
        results_sorted = sorted(results, key=lambda x: x.get(kpi) or 0, reverse=reverse)

        return {
            "success": True,
            "comparacion": results_sorted,
            "mejor": results_sorted[0]["molde"] if results_sorted else None,
            "kpi": kpi,
            "periodo": periodo
        }

    def tool_list_codigos_por_molde(self, molde_id: str, periodo: str = "todo", maquinas: List[int] = None) -> Dict:
        """Lista códigos asociados a un molde con sus métricas."""
        mid = str(molde_id).replace("'", "''").upper()
        
        # Construir filtros
        filters = {"molde": mid, "relative": periodo}
        if maquinas:
            filters["maquinas"] = maquinas
        
        # Ejecutar consulta con group_by por CODIGO
        payload = {
            "kpi": "total_piezas",
            "filters": filters,
            "group_by": ["CODIGO"],
            "order_by": [{"field": "total_piezas", "dir": "desc"}],
            "limit": 200
        }
        
        res = self.tool_query_produccion(payload)
        
        if not res["success"]:
            return {"success": False, "error": res.get("error")}
        
        return {
            "success": True,
            "molde_id": mid,
            "periodo": periodo,
            "total_codigos": res.get("rows", 0),
            "codigos": res.get("data", []),
            "sql": res.get("sql")
        }

    def execute_tool(self, name: str, arguments: Dict) -> str:
        if name == "get_molde":
            result = self.tool_get_molde(arguments.get("molde_id", ""))
        elif name == "buscar_molde":
            result = self.tool_buscar_molde(
                descripcion=arguments.get("descripcion"),
                tonelaje=arguments.get("tonelaje"),
                tonelaje_min=arguments.get("tonelaje_min"),
                tonelaje_max=arguments.get("tonelaje_max")
            )
        elif name == "query_produccion":
            result = self.tool_query_produccion(arguments)
        elif name == "comparar_moldes":
            result = self.tool_comparar_moldes(
                moldes=arguments.get("moldes", []),
                kpi=arguments.get("kpi", "scrap_pct"),
                periodo=arguments.get("periodo", "ultimo_mes")
            )
        elif name == "list_codigos_por_molde":
            result = self.tool_list_codigos_por_molde(
                molde_id=arguments.get("molde_id", ""),
                periodo=arguments.get("periodo", "todo"),
                maquinas=arguments.get("maquinas")
            )
        else:
            result = {"success": False, "error": f"Tool desconocida: {name}"}

        return json.dumps(result, ensure_ascii=False, default=str)

    # -------- RESPONSES CALL --------
    def _responses_create(self, *, instructions: str, input_items: Any, tools: List[Dict],
                          tool_choice: Any, temperature: float, max_output_tokens: int,
                          previous_response_id: Optional[str]) -> Any:
        """
        Wrapper para Responses API (stateful si previous_response_id existe).
        """
        kwargs = dict(
            model="gpt-5.2",
            instructions=instructions,
            input=input_items,
            tools=tools,
            tool_choice=tool_choice,
            temperature=temperature,
            max_output_tokens=max_output_tokens,
            store=True,  # clave para mantener estado
        )
        if previous_response_id:
            kwargs["previous_response_id"] = previous_response_id

        return client.responses.create(**kwargs)

    # -------- PROCESS QUERY --------
    def process_query(self, pregunta: str, session_id: str = "default") -> str:
        pregunta = (pregunta or "").strip()
        if not pregunta:
            return "Por favor, escribe una pregunta válida."

        user_name = self.context.get_user_name(session_id)
        today = today_local_str()

        system_prompt = f"""Eres Atenea, la asistente de IA de Taurus. Experta en producción industrial y moldes de inyección.
FECHA ACTUAL (PLANTA): {today}
{f"USUARIO: {user_name}" if user_name else ""}

REGLAS:
1) Si piden info/ficha de un molde → usa get_molde
2) Si preguntan por scrap/OEE/eficiencia/piezas → usa query_produccion
3) Si buscan un molde sin saber el código → usa buscar_molde
4) Si quieren comparar moldes → usa comparar_moldes
5) Si preguntan QUÉ CÓDIGOS/PIEZAS usa un molde → usa list_codigos_por_molde (NO query_produccion con filters.codigo)
6) Si NO especifican período, query_produccion usa ÚLTIMO MES por defecto (esto es intencional).
7) Si el usuario da un rango (ej. 2024-01-01 a 2025-01-09), usa filters.date_range = ["YYYY-MM-DD","YYYY-MM-DD"] (SI está soportado).
8) Si el usuario pide histórico completo ("desde el inicio", "todo el histórico"), usa filters.relative="todo" (sin filtro de fecha).
9) NO inventes limitaciones: si existe filters.date_range o relative="todo", úsalo.
10) NO uses join a menos que necesites datos del catálogo de moldes.
11) NO inventes filtros que el usuario no dio: si no mencionó máquina o código específico, NO los agregues.
12) Explica resultados de forma clara y accionable. Cierra con 1 pregunta breve o 2-3 opciones.
"""

        # Extracciones del texto del usuario (para inyección robusta en tool-calls)
        molde_id = extract_molde_id(pregunta)
        codigo = extract_codigo(pregunta)
        maq = extract_maq(pregunta)
        month_filter = extract_month_filter(pregunta)
        day_filter = extract_day_filter(pregunta)
        date_range = extract_date_range(pregunta)
        full_history = wants_all_history(pregunta)

        # Heurística: sugerir tool_choice cuando conviene (formato Responses)
        tool_choice: Any = "auto"
        if molde_id and wants_molde_info(pregunta):
            tool_choice = {"type": "function", "name": "get_molde"}
        elif molde_id and wants_codigos_asociados(pregunta):
            tool_choice = {"type": "function", "name": "list_codigos_por_molde"}
        elif wants_metrics(pregunta) and (molde_id or codigo or maq is not None or date_range is not None or full_history):
            tool_choice = {"type": "function", "name": "query_produccion"}

        # Temperatura
        is_analytical = wants_metrics(pregunta) or bool(molde_id)
        temp = 0.30 if is_analytical else 0.70

        # Estado tipo ChatGPT
        prev_id = self.context.get_last_response_id(session_id)

        try:
            # 1) Primer request: solo el mensaje del usuario (stateful)
            response = self._responses_create(
                instructions=system_prompt,
                input_items=[{"role": "user", "content": pregunta}],
                tools=TOOLS,
                tool_choice=tool_choice,
                temperature=temp,
                max_output_tokens=1200,
                previous_response_id=prev_id
            )

            # 2) Tool loop (si el modelo pide tools)
            for _ in range(8):
                tool_calls = [it for it in (response.output or []) if getattr(it, "type", None) == "function_call"]
                if not tool_calls:
                    break

                outputs = []
                for tc in tool_calls:
                    func_name = tc.name
                    # args pueden venir como string JSON
                    try:
                        func_args = json.loads(tc.arguments) if isinstance(tc.arguments, str) else (tc.arguments or {})
                    except Exception:
                        func_args = {}

                    # -------- INYECCIÓN ROBUSTA --------
                    if func_name == "query_produccion":
                        f = func_args.get("filters") or {}
                        f = clean_filters(f)  # <-- CLAVE

                        # Detectores para enforce_user_driven_filters
                        user_asked_codigo = bool(extract_codigo(pregunta))
                        user_asked_maquina = (extract_maq(pregunta) is not None)

                        # Entities actuales (del texto) o último conocido (para follow-ups tipo: "En octubre 2025")
                        last = self.context.get_last_entities(session_id)
                        molde_ctx = molde_id or last.get("molde_id")
                        codigo_ctx = codigo or last.get("codigo")
                        maq_ctx = maq if maq is not None else last.get("maq")

                        # fecha REAL, no llaves vacías
                        has_any_date_key = has_real_date_filter(f)

                        # Detecta si es consulta de "códigos asociados"
                        is_codigos_asociados = wants_codigos_asociados(pregunta) and molde_ctx

                        if is_codigos_asociados:
                            # NO filtros inventados para "códigos asociados"
                            f.pop("codigo", None)
                            f.pop("maquina", None)
                            f.pop("maquinas", None)

                            func_args["kpi"] = "total_piezas"
                            func_args["group_by"] = ["CODIGO"]
                            func_args["order_by"] = [{"field": "total_piezas", "dir": "desc"}]
                            func_args["limit"] = 200

                            # histórico completo recomendado para este caso
                            f["relative"] = "todo"
                        else:
                            # Inyecta entidades si faltan
                            if molde_ctx and "molde" not in f:
                                f["molde"] = molde_ctx
                            if codigo_ctx and "codigo" not in f:
                                f["codigo"] = codigo_ctx
                            if maq_ctx is not None and "maquina" not in f:
                                f["maquina"] = int(maq_ctx)

                        # Rango ISO explícito (prioridad alta)
                        if date_range and "date_range" not in f:
                            f["date_range"] = [date_range[0], date_range[1]]
                            has_any_date_key = True

                        # Mes explícito del usuario (octubre 2025)
                        if month_filter:
                            model_month = f.get("month")
                            nm = normalize_month_value(model_month) if model_month is not None else None
                            if (not has_any_date_key) or (model_month is not None and nm is None):
                                f["month"] = month_filter
                                has_any_date_key = True

                        # Normaliza month si viene en formatos raros
                        if "month" in f:
                            nm = normalize_month_value(f.get("month"))
                            if nm:
                                f["month"] = nm

                        # Histórico completo si lo pidió (aunque antes vinieran llaves vacías)
                        if (not has_any_date_key) and full_history and "relative" not in f:
                            f["relative"] = "todo"

                        # Aplicar filtros dirigidos por el usuario (evita que el modelo invente)
                        if not is_codigos_asociados:
                            f = enforce_user_driven_filters(f,
                                user_asked_codigo=user_asked_codigo,
                                user_asked_maquina=user_asked_maquina
                            )

                        f = clean_filters(f)  # una pasada final
                        func_args["filters"] = f

                    if func_name == "get_molde" and molde_id and not func_args.get("molde_id"):
                        func_args["molde_id"] = molde_id

                    # Ejecutar tool
                    result = self.execute_tool(func_name, func_args)

                    outputs.append({
                        "type": "function_call_output",
                        "call_id": tc.call_id,
                        "output": result
                    })

                # Guarda contexto de entidades para follow-ups
                self.context.set_last_entities(session_id, molde_id=molde_id, codigo=codigo, maq=maq)

                # Continuar la conversación usando previous_response_id del response actual
                response = self._responses_create(
                    instructions=system_prompt,
                    input_items=outputs,
                    tools=TOOLS,
                    tool_choice="auto",
                    temperature=temp,
                    max_output_tokens=1200,
                    previous_response_id=response.id
                )

            # 3) Respuesta final
            respuesta = (response.output_text or "").strip()
            if not respuesta:
                respuesta = "No pude generar una respuesta. ¿Podrías reformular tu pregunta?"

            # Guardar estado y memoria local
            self.context.set_last_response_id(session_id, response.id)
            self.context.add(session_id, pregunta, respuesta)
            return respuesta

        except Exception as e:
            # Fallback simple: si el prev_id expiró o hay problema stateful, reintenta stateless con historial
            print(f"[ERROR] {e}")

            try:
                history = self.context.get_messages(session_id)
                stateless_input = []
                stateless_input.extend(history)
                stateless_input.append({"role": "user", "content": pregunta})

                response = self._responses_create(
                    instructions=system_prompt,
                    input_items=stateless_input,
                    tools=TOOLS,
                    tool_choice=tool_choice,
                    temperature=temp,
                    max_output_tokens=1200,
                    previous_response_id=None
                )

                respuesta = (response.output_text or "").strip()
                if not respuesta:
                    respuesta = "Disculpa, tuve un problema técnico. ¿Podrías intentar de nuevo?"

                # Reinicia cadena stateful con este response
                self.context.set_last_response_id(session_id, response.id)
                self.context.add(session_id, pregunta, respuesta)
                return respuesta

            except Exception as e2:
                print(f"[ERROR FALLBACK] {e2}")
                return "Disculpa, tuve un problema técnico. ¿Podrías intentar de nuevo?"


# ============================================================
# ENDPOINTS
# ============================================================
assistant = HybridAssistant(DATABASE_URL)

@app.get("/health")
async def health_check():
    status = {
        "api": "ok",
        "database_url": DATABASE_URL,
        "database_exists": os.path.exists(DATABASE_URL),
        "tables": []
    }

    if status["database_exists"]:
        try:
            with sqlite3.connect(DATABASE_URL) as conn:
                cursor = conn.execute("SELECT name FROM sqlite_master WHERE type='table';")
                status["tables"] = [row[0] for row in cursor.fetchall()]
                status["database"] = "ok"
        except Exception as e:
            status["database"] = f"error: {str(e)}"

    return status


@app.post("/asistente")
async def asistente_endpoint(request: AsistenteRequest):
    pregunta = request.pregunta.strip() if request.pregunta else ""
    if not pregunta:
        return {"respuesta": "Por favor, escribe una pregunta válida."}

    try:
        respuesta = assistant.process_query(pregunta, request.session_id or "default")
        return {"respuesta": respuesta}
    except Exception as e:
        print(f"[ERROR] {e}")
        return {"respuesta": "Disculpa, hubo un error inesperado."}


############################################
# Endpoint para el Home (Frontend)
############################################

@app.get("/")
def home(request: Request):
    return templates.TemplateResponse("index.html", {"request": request})


# -------- Para ejecutar localmente --------
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)