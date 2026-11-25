CREATE TABLE `sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`outlet` text NOT NULL,
	`url` text NOT NULL,
	`backfill` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sources_url_unique` ON `sources` (`url`);--> statement-breakpoint
INSERT INTO `sources` (`outlet`, `url`, `backfill`) VALUES
	('Infobae Perú', 'https://www.infobae.com/arc/outboundfeeds/rss/category/peru/', 0),
	('RPP', 'https://rpp.pe/rss', 0),
	('La República', 'https://larepublica.pe/rss/sociedad.xml', 0),
	('El Comercio', 'https://elcomercio.pe/arcio/rss/category/lima/', 0),
	('Correo', 'https://diariocorreo.pe/arcio/rss/', 0),
	('Trome', 'https://trome.com/arcio/rss/', 0),
	('Andina', 'https://andina.pe/agencia/rss/3.xml', 0),
	('Convoca', 'https://convoca.pe/rss.xml', 0),
	('IDL-Reporteros', 'https://www.idl-reporteros.pe/feed/', 0),
	('El Tiempo', 'https://eltiempo.pe/feed/', 0),
	('Diario Sin Fronteras', 'https://www.diariosinfronteras.com.pe/feed/', 0),
	('El Comercio', 'https://elcomercio.pe/sitemap/news/lima/?outputType=xml', 1),
	('El Comercio', 'https://elcomercio.pe/sitemap/news/peru/?outputType=xml', 1),
	('El Comercio', 'https://elcomercio.pe/sitemap/news/politica/?outputType=xml', 1),
	('Correo', 'https://diariocorreo.pe/sitemap/news/peru/?outputType=xml', 1),
	('Correo', 'https://diariocorreo.pe/sitemap/news/edicion/?outputType=xml', 1),
	('Trome', 'https://trome.com/sitemap/news/actualidad/?outputType=xml', 1),
	('La República', 'https://larepublica.pe/sitemap/sociedad.xml', 1),
	('La República', 'https://larepublica.pe/sitemap/politica.xml', 1),
	('Andina', 'https://andina.pe/agencia/news-sitemap.xml', 1);
