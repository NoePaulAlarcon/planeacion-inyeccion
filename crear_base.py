import sqlite3
import pandas as pd
import os
from datetime import datetime, timedelta
import re
############################################
# Funciones para la tabla "produccion"
############################################


def crear_tabla():
    conn = sqlite3.connect('produccion.db')
    cursor = conn.cursor()
    # Eliminar la tabla si ya existe
    cursor.execute('DROP TABLE IF EXISTS "produccion"')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS "produccion" (
            "WEEK" INTEGER, "FECHA" TEXT, "X" TEXT, "MAQ" INTEGER, "N CTRL" TEXT, "NOMBRE COMPLETO" TEXT,
            "CODIGO" TEXT, "DESCRIPCIÓN" TEXT, "MOLDE" TEXT, "CAVIDAD" INTEGER, "OK" INTEGER, "TC REAL" REAL, "NOK" INTEGER,
            "PLASTA" INTEGER, "T PARO 1" REAL, "CODIGO PARO 1" TEXT, "TIEMPO DISPONIBLE" REAL,
            "T PARO 2" REAL, "CODIGO PARO 2" TEXT, "T PARO 3" REAL, "CODIGO PARO 3" TEXT,
            "T PARO 4" REAL, "CODIGO PARO 4" TEXT, "TIEMPO EFECTIVO" REAL, "DISPONIB" REAL,
            "Eficiencia" REAL, "CALIDAD" REAL, "OEE" REAL, "OBSERVACIONES" TEXT,
            "Fractura A" INTEGER, "Rebaba B" INTEGER, "Incompleta C" INTEGER, "Rechupe D" INTEGER,
            "Rafaga E" INTEGER, "Arranque F" INTEGER, "Deformación G" INTEGER, "Dif Tono H" INTEGER,
            "Contaminadas I" INTEGER, "Mal retrabajo J" INTEGER, "Marca de Botador K" INTEGER,
            "Rayadas golpe L" INTEGER, "Manchas M" INTEGER, "Vibracion N" INTEGER, "Otros" INTEGER, "CAT" TEXT, "SEMI 0 / AUTO 1" INTEGER, "EFICIENCIA OPERADOR" REAL,
            "MP1" TEXT, "MP2" TEXT, "MP3" TEXT,
            "CMP1" FLOAT, "CMP2" FLOAT, "CMP3" FLOAT, "Machine" INTEGER
        )
    ''')
    conn.commit()
    conn.close()
    print("Tabla 'produccion' creada o verificada exitosamente.")

def insertar_datos():
    ruta_archivos = '/Users/noepaulalarcon/Documents/ESTN/Taurus Producción'

    if not os.path.exists(ruta_archivos):
        print(f"Error: La carpeta '{ruta_archivos}' no existe. Verifica la ruta.")
        return

    # Corregir el patrón (sin tilde en "Produccion")
    patron_produccion = re.compile(r'^Produccion_.+\.xlsx$', re.IGNORECASE)  # <-- Cambio aquí
    
    archivos_excel = [
        f for f in os.listdir(ruta_archivos)
        if patron_produccion.match(f)  # Ahora sí coincidirá con tus archivos
        and not f.startswith('~$')
        and f.endswith('.xlsx')
    ] # Elimina la línea que sobrescribe archivos_excel

    conn = sqlite3.connect('produccion.db')
    columnas_db = [col[1] for col in conn.execute("PRAGMA table_info(produccion)").fetchall()]

    for archivo in archivos_excel:
        try:
            ruta_archivo = os.path.join(ruta_archivos, archivo)
            # Verificar si la hoja "REGISTRO" existe
            xls = pd.ExcelFile(ruta_archivo)
            if 'REGISTRO' not in xls.sheet_names:
                print(f"El archivo '{archivo}' no tiene hoja 'REGISTRO'. Saltando...")
                continue
                
            df = pd.read_excel(ruta_archivo, sheet_name="REGISTRO")

            # Comparar columnas
            columnas_archivo = df.columns.tolist()
            columnas_faltantes = [col for col in columnas_db if col not in columnas_archivo]

            if columnas_faltantes:
                print(f"El archivo '{archivo}' tiene columnas faltantes: {columnas_faltantes}")
                continue

            # Alinear columnas con la tabla de la base de datos
            df = df.reindex(columns=columnas_db, fill_value=0)

            # Insertar datos en la tabla
            df.to_sql('produccion', conn, if_exists='append', index=False)
            print(f"Datos del archivo '{archivo}' insertados correctamente.")
        except Exception as e:
            print(f"Error procesando el archivo '{archivo}': {e}")

    conn.close()

############################################
# Funciones para cargar datos de PT
############################################

def crear_tablas_pt():
    conn = sqlite3.connect('produccion.db')
    cursor = conn.cursor()

    # ---------- Tabla pt_componentes ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS pt_componentes (
            pt_codigo    TEXT NOT NULL,
            pieza_codigo TEXT NOT NULL,
            tipo         TEXT,                 --  nueva columna
            cantidad     INTEGER NOT NULL,
            molde        TEXT NOT NULL,
            PRIMARY KEY (pt_codigo, pieza_codigo)
        )
    ''')

    # ---------- Tabla movimientos_pts ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS movimientos_pts (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            pt_codigo     TEXT NOT NULL,
            tipo          TEXT NOT NULL CHECK (tipo IN ('ensamble', 'salida', 'ajuste')),
            cantidad      INTEGER NOT NULL,
            fecha_registro TEXT DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # ---------- Tabla pt_descripciones ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS pt_descripciones (
            pt_codigo       TEXT PRIMARY KEY,
            descripcion_pt  TEXT,
            nivel           REAL
        )
    ''')

    # ---------- Tabla movimientos_piezas ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS movimientos_piezas (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            codigo_pieza  TEXT,
            tipo          TEXT NOT NULL CHECK (tipo IN ('inyeccion', 'ensamble', 'ajuste')),
            cantidad      INTEGER,
            fecha_registro DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # ---------- Tabla conteos_fisicos_pts ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS conteos_fisicos_pts (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            pt_codigo     TEXT NOT NULL,
            cantidad      INTEGER NOT NULL,
            fecha_conteo  TEXT DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # ---------- Tabla stock_actual ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS stock_actual (
            codigo_pieza        TEXT PRIMARY KEY,
            cantidad            REAL NOT NULL DEFAULT 0,
            fecha_actualizacion TEXT DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    # ---------- Tabla stock_actual_pts ----------
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS stock_actual_pts (
            pt_codigo           TEXT PRIMARY KEY,
            cantidad            REAL NOT NULL DEFAULT 0,
            fecha_actualizacion TEXT DEFAULT CURRENT_TIMESTAMP
        )
    ''')

    conn.commit()   # ← 1 solo commit al final
    conn.close()
    print("Tablas PT creadas/verificadas: pt_componentes, pp_tiempos, movimientos_pts, pt_descripciones, conteos_fisicos_pts")

def cargar_datos_pt():
    ruta_archivo = '/Users/noepaulalarcon/Documents/ESTN/Taurus Producción/PT_codigos.xlsx'
    conn = None
    try:
        df = pd.read_excel(
            ruta_archivo,
            sheet_name="PT",
            usecols=[
                "CÓDIGO PT",
                "CÓDIGO DE CMP",
                "NIV",
                "CANTIDAD",
                "TIEMPO CICLO hrs",
                "DESCRIPCIÓN CMP",
                "DESCRIPCIÓN PT",
                "TIPO",
                "MOLDE"                 # ← ¡ahora sí la leemos!
            ],
            dtype={
                "CÓDIGO PT": str,
                "CÓDIGO DE CMP": str,
                "NIV": str,
                "CANTIDAD": float,
                "DESCRIPCIÓN PT": str,
                "TIPO": str,
                "MOLDE": str            # ← tipo para la nueva columna
            }
        )

        df["NIV"] = pd.to_numeric(df["NIV"], errors='coerce').fillna(0.0)

        df = df.rename(columns={
            "CÓDIGO PT": "pt_codigo",
            "CÓDIGO DE CMP": "pieza_codigo",
            "NIV": "nivel",
            "CANTIDAD": "cantidad",
            "TIEMPO CICLO hrs": "tiempo_ciclo",
            "DESCRIPCIÓN CMP": "descripcion",
            "DESCRIPCIÓN PT": "descripcion_pt",
            "TIPO": "tipo",
            "MOLDE": "molde"           # ← ahora existe, se renombra sin problemas
        })


        conn = sqlite3.connect('produccion.db')

        # ------- Componentes PT (ahora incluye 'tipo') -------
        df_componentes = df[["pt_codigo", "pieza_codigo", "tipo", "cantidad", "molde"]]
        df_componentes.to_sql('pt_componentes', conn, if_exists='replace', index=False)

        df_descripciones_pt = df[["pt_codigo", "descripcion_pt", "nivel"]].drop_duplicates("pt_codigo")
        df_descripciones_pt.to_sql('pt_descripciones', conn, if_exists='replace', index=False)

        print(f"✅ Datos de PT cargados: {len(df)} registros")

    except Exception as e:
        print(f"🚨 Error: {e}")
    finally:
        if conn:
            conn.close()
############################################
# Funciones para la tabla "moldes"
############################################

def crear_tabla_moldes():
    """
    Crea (o recrea) la tabla 'moldes' con la estructura deseada.
    """
    with sqlite3.connect("produccion.db") as conn:
        c = conn.cursor()
        # Si quieres conservar datos antiguos, quita el DROP
        c.execute("DROP TABLE IF EXISTS moldes")
        c.execute("""
            CREATE TABLE IF NOT EXISTS moldes (
                molde        TEXT PRIMARY KEY,
                descripcion  TEXT,
                tonelaje     REAL,
                tc           REAL,
                cavidades    INTEGER,
                pc_hora      REAL
            )
        """)
    print("Tabla 'moldes' creada/verificada correctamente.")


def cargar_datos_moldes():
    """
    Lee el archivo MOLDES.xlsx (hoja 'MOLDES') y vuelca su contenido
    en la tabla 'moldes'.
    """
    ruta_excel = ("/Users/noepaulalarcon/Documents/ESTN/"
                  "Taurus Producción/MOLDES.xlsx")

    # Leer solo las columnas necesarias
    df = pd.read_excel(
        ruta_excel,
        sheet_name="MOLDES",
        usecols=[
            "MOLDE", "DESCRIPCIÓN", "TONELAJE", "TC", "CAVIDADES", "PC/HORA"
        ]
    )

    # Renombrar para que coincidan con los nombres de la tabla
    df = df.rename(columns={
        "MOLDE": "molde",
        "DESCRIPCIÓN": "descripcion",
        "TONELAJE": "tonelaje",
        "TC": "tc",
        "CAVIDADES": "cavidades",
        "PC/HORA": "pc_hora"
    })

    # Guardar en SQLite
    with sqlite3.connect("produccion.db") as conn:
        df.to_sql("moldes", conn, if_exists="replace", index=False)

    print(f"✅ Datos de moldes cargados: {len(df)} registros")
############################################
# Funciones para la tabla "pt_tc" (tiempos ciclo PT)
############################################

def crear_tabla_pt_tc():
    """
    Crea (o recrea) la tabla 'pt_tc' con la estructura deseada.
    """
    with sqlite3.connect("produccion.db") as conn:
        c = conn.cursor()
        c.execute("DROP TABLE IF EXISTS pt_tc")   # quítalo si quieres conservar datos
        c.execute("""
            CREATE TABLE IF NOT EXISTS pt_tc (
                code        TEXT PRIMARY KEY,
                name        TEXT,
                tc_s        REAL,     -- tiempo ciclo en segundos
                dl          REAL,     -- si DL es un número; usa TEXT si fuese texto
                piezas      REAL,
                piezas_hh   REAL
            )
        """)
    print("Tabla 'pt_tc' creada/verificada correctamente.")


def cargar_datos_pt_tc():
    """
    Lee el archivo TC_PT.xlsx (hoja 'TC_PT') y lo carga en la tabla 'pt_tc'.
    """
    ruta_excel = ("/Users/noepaulalarcon/Documents/ESTN/"
                  "Taurus Producción/TC_PT.xlsx")

    # Leer las columnas necesarias
    df = pd.read_excel(
        ruta_excel,
        sheet_name="TC_PT",
        usecols=[
            "CODE", "NAME", "TC_(S)", "DL", "PIEZAS", "PIEZAS HH"
        ]
    )

    # Renombrar para que coincidan con la tabla
    df = df.rename(columns={
        "CODE": "code",
        "NAME": "name",
        "TC_(S)": "tc_s",
        "DL": "dl",
        "PIEZAS": "piezas",
        "PIEZAS HH": "piezas_hh"
    })

    # Guardar en SQLite
    with sqlite3.connect("produccion.db") as conn:
        df.to_sql("pt_tc", conn, if_exists="replace", index=False)
 
    print(f"✅ Datos de TCs cargados: {len(df)} registros")
############################################
# Tabla "personal"
############################################

def crear_tabla_personal():
    """
    Crea (o recrea) la tabla 'personal' donde se almacenará la información
    del archivo PERSONAL.xlsx (hoja 'personal').
    """
    with sqlite3.connect("produccion.db") as conn:
        c = conn.cursor()
        c.execute("DROP TABLE IF EXISTS personal")        # quítalo si quieres conservar datos antiguos
        c.execute("""
            CREATE TABLE IF NOT EXISTS personal (
                puesto                TEXT PRIMARY KEY,
                personal_fijo         REAL,               -- usa REAL para admitir decimales si los hay
                m0tores               REAL,
                procesos_adicionales  TEXT
            )
        """)
    print("Tabla 'personal' creada/verificada correctamente.")


def cargar_datos_personal():
    """
    Lee /PERSONAL.xlsx (hoja 'PERSONAL') y carga sus columnas en la tabla 'personal'.
    """
    ruta_excel = ("/Users/noepaulalarcon/Documents/ESTN/"
                  "Taurus Producción/PERSONAL.xlsx")

    # Leer únicamente las columnas solicitadas
    df = pd.read_excel(
        ruta_excel,
        sheet_name="PERSONAL",          # asegúrate de que la hoja se llame así
        usecols=["PUESTO",
                 "PERSONAL FIJO",
                 "M0TORES",
                 "PROCESOS ADICIONALES"]
    )

    # Renombrar para que coincidan con los nombres de la tabla
    df = df.rename(columns={
        "PUESTO": "puesto",
        "PERSONAL FIJO": "personal_fijo",
        "M0TORES": "m0tores",
        "PROCESOS ADICIONALES": "procesos_adicionales"
    })

    # Guardar en SQLite
    with sqlite3.connect("produccion.db") as conn:
        df.to_sql("personal", conn, if_exists="replace", index=False)

    print(f"✅ Datos de personal cargados: {len(df)} registros")

############################################
# Funciones para la tabla "tn_maq" (tonelaje de máquinas)
############################################

def crear_tabla_tn_maq():
    """
    Crea (o recrea) la tabla 'tn_maq' con los campos MAQ y Tn.
    """
    with sqlite3.connect("produccion.db") as conn:
        c = conn.cursor()
        c.execute("DROP TABLE IF EXISTS tn_maq")          # quítalo si deseas conservar datos anteriores
        c.execute("""
            CREATE TABLE IF NOT EXISTS tn_maq (
                maq INTEGER PRIMARY KEY,   -- número de máquina
                tn  REAL                   -- tonelaje
            )
        """)
    print("Tabla 'tn_maq' creada/verificada correctamente.")


def cargar_datos_tn_maq():
    """
    Lee /TN_MAQ.xlsx (hoja 'TN_MAQ') y lo inserta en la tabla 'tn_maq'.
    """
    ruta_excel = ("/Users/noepaulalarcon/Documents/ESTN/"
                  "Taurus Producción/TN_MAQ.xlsx")

    # Leer únicamente las columnas requeridas
    df = pd.read_excel(
        ruta_excel,
        sheet_name="TN_MAQ",      # respeta mayúsculas/minúsculas
        usecols=["MAQ", "Tn"]
    )

    # Renombrar para coincidir con la tabla
    df = df.rename(columns={"MAQ": "maq", "Tn": "tn"})

    # Volcar a SQLite
    with sqlite3.connect("produccion.db") as conn:
        df.to_sql("tn_maq", conn, if_exists="replace", index=False)

    print(f"✅ Tonelajes cargados: {len(df)} registros")

############################################
# Funciones para matriz máquina–molde (CORREGIDO)
############################################

def crear_tabla_maquina_molde():
    conn = sqlite3.connect('produccion.db')
    c = conn.cursor()
    c.execute("DROP TABLE IF EXISTS maquina_molde")
    c.execute("""
        CREATE TABLE IF NOT EXISTS maquina_molde (
            maquina INTEGER NOT NULL,
            molde   TEXT NOT NULL,
            permitido INTEGER NOT NULL CHECK(permitido IN (0,1)),
            PRIMARY KEY (maquina, molde)
        )
    """)
    conn.commit()
    conn.close()
    print("Tabla 'maquina_molde' creada/verificada exitosamente.")


def cargar_matriz_maquina_molde():
    ruta_excel = '/Users/noepaulalarcon/Documents/ESTN/Taurus Producción/Matriz maquina molde.xlsx'
    
    # Asumiendo que los encabezados (CODE, NAME, etc.) están en la PRIMERA fila del Excel
    df = pd.read_excel(
        ruta_excel, 
        sheet_name=0, 
        header=0     # Usa la primera fila como encabezados
    )
    
    # Verificar nombres de columnas después de la lectura
    print("Columnas del DataFrame leídas:", df.columns.tolist()) 
    
    # Asegurar que la columna CODE existe (sin espacios adicionales)
    df = df.rename(columns=lambda x: str(x).strip()) # Convertir a str por si acaso y luego strip
    
    # Es buena práctica verificar si 'CODE' está en las columnas ANTES de intentar renombrar o indexar
    if "CODE" not in df.columns:
        print("Error: La columna 'CODE' no se encontró después de leer el Excel y renombrar.")
        print("Columnas actuales:", df.columns.tolist())
        # Aquí podrías manejar el error, por ejemplo, no continuar o usar una columna por defecto
        return # Salir de la función si 'CODE' no existe

    # No necesitas renombrar "CODE" a "CODE" si ya se llama así y está limpio
    # df = df.rename(columns={"CODE": "CODE"}) 
    
    # Establecer CODE como índice
    try:
        df = df.set_index("CODE")
    except KeyError:
        print(f"Error al intentar establecer 'CODE' como índice. Columnas disponibles: {df.columns.tolist()}")
        return

    # Seleccionar columnas de máquinas (desde la columna 15 hasta 26)
    # Esta lógica podría necesitar revisión si los nombres de las columnas numéricas
    # no son exactamente '15', '14', etc. después de la lectura.
    columnas_maquinas = [col for col in df.columns if str(col).isdigit()] 
    
    registros = []
    for molde, fila in df.iterrows():
        for col_name in columnas_maquinas:
            maquina = int(col_name) # Asegúrate que col_name sea un string que represente un int
            valor = str(fila[col_name]).strip().upper()
            if valor == 'I':
                registros.append((maquina, str(molde), 1))
    
    # Insertar datos en SQLite
    if registros: # Solo intentar insertar si hay registros
        conn = sqlite3.connect('produccion.db')
        c = conn.cursor()
        c.executemany(
            "INSERT OR REPLACE INTO maquina_molde (maquina, molde, permitido) VALUES (?, ?, ?)",
            registros
        )
        conn.commit()
        conn.close()
        print(f"Datos cargados: {len(registros)} registros desde Excel.")
    else:
        print("No se encontraron registros para cargar en la base de datos.")

############################################
# Ejecución principal
############################################

if __name__ == "__main__":
    crear_tabla()
    insertar_datos()

    crear_tablas_pt()
    cargar_datos_pt()

    crear_tabla_maquina_molde()
    cargar_matriz_maquina_molde()

    crear_tabla_moldes()
    cargar_datos_moldes()

    crear_tabla_pt_tc()
    cargar_datos_pt_tc()

    # --- NUEVO ---
    crear_tabla_tn_maq()
    cargar_datos_tn_maq()
    
    # --- PERSONAL ---
    crear_tabla_personal()
    cargar_datos_personal()

