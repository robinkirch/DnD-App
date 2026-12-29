-- Vielseitige Waffen: Angriffe „Zweihändig …“ gehen nur mit freier Nebenhand (`requiresFree`).
-- Gilt für schon importierte Items, die auch einen Angriff „Einhändig …“ haben. LIKE ohne Umlaut, damit der
-- Zeichensatz der Verbindung keine Rolle spielt.
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[0].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[0].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[0].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[1].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[1].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[1].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[2].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[2].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[2].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[3].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[3].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[3].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[4].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[4].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[4].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[5].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[5].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[5].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[6].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[6].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[6].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[7].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[7].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[7].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[8].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[8].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[8].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
UPDATE RecipeItemData SET data = JSON_SET(data, '$.actions[9].requiresFree', JSON_ARRAY('nebenhand'))
WHERE JSON_UNQUOTE(JSON_EXTRACT(data, '$.actions[9].label.de')) LIKE 'Zweih%ndig%'
  AND JSON_EXTRACT(data, '$.actions[9].requiresFree') IS NULL
  AND JSON_SEARCH(data, 'one', 'Einh%ndig%', NULL, '$.actions[*].label.de') IS NOT NULL;
