-- Karten ↔ Questbretter (Backend 2.23.0): eine Karte kann mehrere Bretter haben, ein Brett mehrere Karten.
-- Aufträge der verknüpften Bretter lassen sich auf der Karte markieren, vom Brett springt man zur Karte.
CREATE TABLE IF NOT EXISTS `MapQuestBoards` (
  `mapId` varchar(255) NOT NULL,
  `questBoardId` varchar(255) NOT NULL,
  PRIMARY KEY (`mapId`, `questBoardId`),
  KEY `idx_map_questboards_board` (`questBoardId`),
  CONSTRAINT `fk_map_questboards_map` FOREIGN KEY (`mapId`) REFERENCES `Maps` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_map_questboards_board` FOREIGN KEY (`questBoardId`) REFERENCES `QuestBoards` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb3 COLLATE=utf8mb3_general_ci;
