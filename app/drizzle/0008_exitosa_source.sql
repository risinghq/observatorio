-- Exitosa has no feed. Its news sitemap lists about two days of stories, so it
-- joins every run, not only a backfill.
INSERT INTO `sources` (`outlet`, `url`, `backfill`) VALUES
	('Exitosa', 'https://www.exitosanoticias.pe/sitemapNews.xml', 0);
