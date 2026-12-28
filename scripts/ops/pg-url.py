"""Lecture de la chaîne de connexion PostgreSQL (variable d'environnement donnée en argument).

  python3 -I scripts/ops/pg-url.py env SUPABASE_DB_URL
      lignes shell : « ::add-mask:: » (GitHub Actions) puis export PGHOST, PGPORT, PGUSER,
      PGPASSWORD, PGDATABASE, PGSSLMODE (à passer à eval)
  python3 -I scripts/ops/pg-url.py describe DB_URL
      « <hôte>:<port> <ref-projet-ou-vide> » (jamais le mot de passe)

Toute chaîne illisible (par ex. un caractère spécial non encodé dans le mot de passe) donne un
message générique, sans aucun morceau de la chaîne, et le code de sortie 1.
"""
import os
import re
import shlex
import sys
from urllib.parse import parse_qs, unquote, urlsplit

GENERIC = "{name} illisible : vérifiez la chaîne de connexion (caractères spéciaux à encoder)."


def parse(raw):
    u = urlsplit(raw)
    if u.scheme not in ("postgres", "postgresql") or "@" not in u.netloc or u.fragment:
        raise ValueError
    user, password, host, port = u.username, u.password, u.hostname, u.port or 5432
    database = unquote(u.path[1:] if u.path.startswith("/") else u.path) or "postgres"
    if not user or not password or not host or not re.fullmatch(r"[A-Za-z0-9_.-]+", database):
        raise ValueError
    if not re.fullmatch(r"[A-Za-z0-9.-]+", host):
        raise ValueError
    query = parse_qs(u.query, strict_parsing=True) if u.query else {}
    sslmode = query.get("sslmode", ["require"])[0]
    if not re.fullmatch(r"[a-z-]+", sslmode):
        raise ValueError
    values = {
        "PGHOST": host,
        "PGPORT": str(port),
        "PGUSER": unquote(user),
        "PGPASSWORD": unquote(password),
        "PGDATABASE": database,
        "PGSSLMODE": sslmode,
    }
    # Un caractère de contrôle décodé (saut de ligne...) couperait les lignes produites.
    if any(re.search(r"[\x00-\x1f\x7f]", v) for v in values.values()):
        raise ValueError
    return values


def project_ref(v):
    m = re.fullmatch(r"postgres\.([a-z0-9]+)", v["PGUSER"]) or re.fullmatch(
        r"db\.([a-z0-9]+)\.supabase\.co", v["PGHOST"]
    )
    return m.group(1) if m else ""


def main():
    mode, name = sys.argv[1], sys.argv[2]
    try:
        values = parse(os.environ.get(name, ""))
    except Exception:
        print("::error::" + GENERIC.format(name=name) if mode == "env" else GENERIC.format(name=name), file=sys.stderr)
        sys.exit(1)
    if mode == "describe":
        print(f"{values['PGHOST']}:{values['PGPORT']} {project_ref(values)}")
        return
    for key in ("PGHOST", "PGUSER", "PGPASSWORD"):
        # « postgres » seul n'est pas secret : le masquer brouillerait tout le journal.
        if values[key] != "postgres":
            print("echo " + shlex.quote("::add-mask::" + values[key]))
    for key, value in values.items():
        print(f"export {key}={shlex.quote(value)}")


if __name__ == "__main__":
    main()
