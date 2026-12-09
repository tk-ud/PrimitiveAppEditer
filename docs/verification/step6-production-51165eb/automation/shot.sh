#!/bin/sh
R=/e/User/AppEditer/pae-step6-r2
printf 'NAME=%s\n' "'$1'" > $R/automation/_s.py; cat $R/automation/s_shot.py >> $R/automation/_s.py
cd $R/automation && /e/User/AppEditer/PrimitiveAppEditer/.venv312/Scripts/python.exe pae.py _s.py
