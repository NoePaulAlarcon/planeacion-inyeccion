import sqlite3

DB_PATH = 'produccion.db'

def consultar_maquinas_por_molde(molde_input):
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    molde_input = molde_input.strip()
    
    cursor.execute("""
        SELECT maquina
        FROM maquina_molde
        WHERE molde = ? AND permitido = 1
        ORDER BY maquina
    """, (molde_input,))
    
    resultados = cursor.fetchall()
    conn.close()

    if resultados:
        maquinas = [str(row[0]) for row in resultados]
        print(f"✅ El molde '{molde_input}' puede montarse en las siguientes máquinas:")
        print(", ".join(maquinas))
    else:
        print(f"⚠️ El molde '{molde_input}' no tiene máquinas asignadas o no existe en la tabla.")

if __name__ == '__main__':
    molde_usuario = input("Introduce el código del molde que deseas consultar: ")
    consultar_maquinas_por_molde(molde_usuario)
