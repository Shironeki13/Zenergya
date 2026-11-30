#!/usr/bin/env bash
# Reprise CMI : télécharge les sources (lecture seule) dans un dossier.
#   ./scripts/reprise-cmi/sources.sh <dossier> <payeur CMI> [onglet contrats] [nom du payeur dans les factures]
# Les factures sont prises par n° de payeur et par raison sociale du payeur : un même client a souvent plusieurs
# n° de payeur dans CMI (ex. 13 HABITAT : 5300, 3240, 3230).
# Google Sheets (API, compte gcloud) et BigQuery (bq). Aucun envoi, aucune écriture hors du dossier.
set -euo pipefail
DOSSIER=${1:?dossier de sortie}; PAYEUR=${2:?n° du client payeur CMI}; ONGLET=${3:-A}; NOM=${4:-}
PROJET_QUOTA=${PROJET_QUOTA:-fr-dbt-ved-data}
CONTRATS=${CONTRATS:-1sQJSL-sAOM61GedroUPHFK6JplWIjezPT7n-oF4jhXA}
CLIENTS=${CLIENTS:-18_F2bqPZPTFnZ8HJj5awTy2r2Qr76gH-WG5SGMAATq8}
CONTRATHEQUE=${CONTRATHEQUE:-1OfmVzMIBFkfxj8tj7L2fb9jI1m0-mNe6feC1qtv1HZw}
TABLE=${TABLE:-fr-dbt-ved-data.Facturesclient_1_raw_data.Facturesclient_CMI}
mkdir -p "$DOSSIER"
JETON=$(gcloud auth print-access-token)
feuille() { # classeur, plage, fichier
  local plage; plage=$(python3 -I -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1], safe=''))" "$2")
  curl -sf -H "Authorization: Bearer $JETON" -H "X-Goog-User-Project: $PROJET_QUOTA" --get \
    "https://sheets.googleapis.com/v4/spreadsheets/$1/values/$plage" \
    --data-urlencode "valueRenderOption=UNFORMATTED_VALUE" --data-urlencode "dateTimeRenderOption=FORMATTED_STRING" -o "$DOSSIER/$3"
}
feuille "$CONTRATS" "'$ONGLET'!A1:AS20000" contrats.json
feuille "$CLIENTS" "'A'!A1:AH20000" clients.json
feuille "$CONTRATHEQUE" "'1. Commerce'!A1:BR10000" contratheque.json
bq query --use_legacy_sql=false --format=csv --max_rows=200000 \
  "SELECT REGEXP_REPLACE(Affaire, r'^Z', '') contrat, activite, MAX(dateFinContrat) facture_jusqu_au, ROUND(SAFE_DIVIDE(SUM(total_TVA), SUM(total_HT))*100, 1) taux_tva
   FROM \`$TABLE\` WHERE (Payeur = '$PAYEUR' OR (LENGTH('$NOM') > 0 AND STARTS_WITH(UPPER(raisonSocialePayeur), UPPER('$NOM')))) AND dateFacture >= DATE_SUB(CURRENT_DATE(), INTERVAL 3 YEAR) AND total_HT > 0 GROUP BY 1, 2" > "$DOSSIER/factures.csv"
echo "Sources dans $DOSSIER : $(ls "$DOSSIER" | tr '\n' ' ')"
