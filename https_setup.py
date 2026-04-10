import os
import subprocess

# Ruta base
BASE_DIR = os.path.abspath(os.path.dirname(__file__))

# Archivos
cnf_path = os.path.join(BASE_DIR, "openssl.cnf")
cert_path = os.path.join(BASE_DIR, "cert.pem")
key_path = os.path.join(BASE_DIR, "key.pem")

# Contenido mínimo para el archivo openssl.cnf
cnf_content = """
[ req ]
distinguished_name = req_distinguished_name
prompt = no

[ req_distinguished_name ]
CN = localhost
"""

# Crear el archivo openssl.cnf si no existe
if not os.path.exists(cnf_path):
    with open(cnf_path, "w") as f:
        f.write(cnf_content)
    print(f"✅ Archivo openssl.cnf creado en: {cnf_path}")

# Comando OpenSSL para generar certificado
openssl_cmd = [
    "openssl", "req", "-x509", "-newkey", "rsa:2048",
    "-keyout", key_path,
    "-out", cert_path,
    "-days", "365",
    "-nodes",
    "-config", cnf_path
]

# Ejecutar el comando OpenSSL
try:
    subprocess.run(openssl_cmd, check=True)
    print("✅ Certificado y clave generados correctamente.")
except subprocess.CalledProcessError as e:
    print("❌ Error al generar el certificado:", e)
