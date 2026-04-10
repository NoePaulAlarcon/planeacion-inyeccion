import sqlite3

with sqlite3.connect("produccion.db") as conn:
    conn.execute("DROP TABLE IF EXISTS pp_tiempos;")
    conn.commit()
print("✅ Tabla pp_tiempos eliminada.")
