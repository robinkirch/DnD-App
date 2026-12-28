-- Systemwerte am Item (Backend 3.64.0), Teil 2
-- Zweihänder belegen beide Hände, egal in welche Hand sie gelegt werden (Waffen dürfen jetzt auch in die Nebenhand)
UPDATE RecipeItemData
SET data = JSON_SET(data, '$.occupies', JSON_ARRAY('haupthand', 'nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.slot')) = 'haupthand'
  AND JSON_CONTAINS(JSON_EXTRACT(data, '$.occupies'), '"nebenhand"')
  AND NOT JSON_CONTAINS(JSON_EXTRACT(data, '$.occupies'), '"haupthand"');
