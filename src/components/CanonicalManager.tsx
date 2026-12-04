import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import {
  BOOKS_OG_IMAGE,
  CANONICAL_BASE_URL,
  DEFAULT_OG_IMAGE,
  applySeoMetadata,
  buildBreadcrumbSchema,
  normalizeCanonicalPath,
  setDynamicJsonLd,
  upsertMetaTag,
} from "@/lib/seo";

interface RouteMeta {
  title: string;
  description: string;
  schemaType?: string;
  breadcrumbName?: string;
  ogImage?: string;
}

const ROUTE_META_MAP: Record<string, RouteMeta> = {
  "/": {
    title: "Wotho — Livros Digitais, Notícias Globais, Streaming e Webtoons",
    description:
      "Explore a Wotho: biblioteca digital no navegador, jornalismo global em tempo real, streaming de cinema e animes em HD e webtoons em leitura vertical.",
    schemaType: "CollectionPage",
    breadcrumbName: "Início",
    ogImage: DEFAULT_OG_IMAGE,
  },
  "/livros": {
    title: "Biblioteca de Livros Digitais no Navegador — Wotho",
    description:
      "Leia resumos analíticos e guias de estudo, clássicos universais em domínio público, filosofia, conteúdos educacionais e artigos científicos diretamente no navegador na Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Livros Digitais",
    ogImage: BOOKS_OG_IMAGE,
  },
  "/noticias": {
    title: "Notícias Globais em Tempo Real — Wotho",
    description:
      "Cobertura jornalística independente e atualizada sobre tecnologia, ciência, economia, política, futebol, cultura e grandes ideias na Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Notícias",
  },
  "/webtoons": {
    title: "Webtoons & Quadrinhos em Leitura Vertical — Wotho",
    description:
      "Leia histórias em quadrinhos e webtoons em formato scroll vertical de alta definição diretamente no navegador na Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Webtoons",
    ogImage: "https://s4.anilist.co/file/anilistcdn/media/manga/banner/105398-4UrEhdqZukrg.jpg",
  },
  "/animes": {
    title: "Animes e Mangás em Streaming — Wotho",
    description:
      "Catálogo selecionado de animes dublados e legendados em português, episódios, trailers e capítulos de mangá integrados na Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Animes",
    ogImage: "https://s4.anilist.co/file/anilistcdn/media/anime/banner/176496-5oY4k2NRqlYs.jpg",
  },
  "/cinema": {
    title: "Cinema & Séries em Streaming HD — Wotho",
    description:
      "Assista a filmes e séries aclamados com player em alta definição, áudio dublado em português (PT-BR) e legendas completas na Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Cinema & Séries",
    ogImage: "https://image.tmdb.org/t/p/w1280/eZ239CUp1d6OryZEBPnO2n87gMG.jpg",
  },
  "/biblioteca": {
    title: "Minha Estante Pessoal — Wotho",
    description:
      "Acesse seus livros digitais salvos, títulos adquiridos e histórico de leitura na plataforma Wotho.",
  },
  "/para-voce": {
    title: "Recomendações Para Você — Wotho",
    description:
      "Descubra novos livros, webtoons, séries e notícias selecionados com base no seu perfil de leitura na Wotho.",
  },
  "/continuar-lendo": {
    title: "Continuar Leitura — Wotho",
    description:
      "Retome a leitura dos seus livros e webtoons exatamente de onde você parou na Wotho.",
  },
  "/buscar": {
    title: "Busca Global no Acervo — Wotho",
    description:
      "Pesquise por livros, filmes, séries, animes, webtoons, tópicos científicos e notícias na Wotho.",
  },
  "/sobre": {
    title: "Sobre a Wotho — Plataforma de Cultura, Streaming e Leitura",
    description:
      "Conheça a Wotho: plataforma digital de livros no navegador, jornalismo global, webtoons e streaming de cinema e animes.",
    schemaType: "AboutPage",
    breadcrumbName: "Sobre a Wotho",
  },
  "/contato": {
    title: "Contato e Atendimento — Wotho",
    description:
      "Entre em contato com a equipe da Wotho para dúvidas, sugestões de obras, pautas jornalísticas, parcerias editoriais ou suporte.",
    schemaType: "ContactPage",
    breadcrumbName: "Contato",
  },
  "/mapa-do-site": {
    title: "Mapa do Site (Sitemap) — Wotho",
    description:
      "Índice estruturado com todas as páginas canônicas, catálogos e acervo completo da plataforma Wotho.",
    schemaType: "CollectionPage",
    breadcrumbName: "Mapa do Site",
  },
  "/termos": {
    title: "Termos de Uso — Wotho",
    description:
      "Condições gerais de navegação, leitura digital e uso dos serviços da plataforma Wotho.",
    schemaType: "WebPage",
    breadcrumbName: "Termos de Uso",
  },
  "/privacidade": {
    title: "Política de Privacidade — Wotho",
    description:
      "Diretrizes de proteção de dados, conformidade LGPD e privacidade dos usuários da Wotho.",
    schemaType: "WebPage",
    breadcrumbName: "Política de Privacidade",
  },
};

const KNOWN_EXACT_ROUTES = new Set([
  ...Object.keys(ROUTE_META_MAP),
  "/auth",
  "/admin",
  "/perfil",
  "/meu-perfil",
  "/redefinir-senha",
  "/compra/sucesso",
  "/compra/cancelada",
]);

const KNOWN_DYNAMIC_PREFIXES = [
  "/livros/",
  "/ler/",
  "/noticias/",
  "/cinema/",
  "/animes/",
  "/webtoons/",
  "/webtoon/",
  "/conteudo/",
  "/leitura/",
];

const PRIVATE_NOINDEX_PREFIXES = [
  "/auth",
  "/admin",
  "/perfil",
  "/meu-perfil",
  "/redefinir-senha",
  "/compra/",
  "/biblioteca",
  "/continuar-lendo",
  "/para-voce",
  "/buscar",
];

function resolveCanonicalAlias(normalizedPath: string): string {
  if (normalizedPath.startsWith("/ler/")) {
    const id = normalizedPath.slice("/ler/".length).split("/")[0];
    return id ? `/livros/${id}` : "/livros";
  }
  if (normalizedPath.startsWith("/leitura/") || normalizedPath.startsWith("/conteudo/")) {
    const prefix = normalizedPath.startsWith("/conteudo/") ? "/conteudo/" : "/leitura/";
    const id = normalizedPath.slice(prefix.length).split("/")[0];
    return id ? `/livros/${id}` : "/livros";
  }
  if (/^\/animes\/([^/]+)\/manga/.test(normalizedPath)) {
    const id = normalizedPath.split("/")[2];
    return id ? `/animes/${id}` : "/animes";
  }
  if (/^\/webtoon\/([^/]+)\/(ep|ler)/.test(normalizedPath)) {
    const id = normalizedPath.split("/")[2];
    return id ? `/webtoon/${id}` : "/webtoons";
  }
  return normalizedPath;
}

/**
 * Dynamically synchronizes <link rel="canonical">, <meta name="robots">, <meta name="googlebot">,
 * <title>, hreflang alternates, OpenGraph/Twitter tags, and route Schema.org JSON-LD
 * on every client-side SPA transition.
 */
export const CanonicalManager = () => {
  const location = useLocation();

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Ensure referrer policy never reverts to no-referrer (prevents Vercel Code 11 browser verification failure)
    upsertMetaTag(
      'meta[name="referrer"]',
      "name",
      "referrer",
      "strict-origin-when-cross-origin"
    );

    // Guarantee Google & Bing Webmaster verification tags remain intact in <head>
    upsertMetaTag(
      'meta[name="google-site-verification"]',
      "name",
      "google-site-verification",
      "n_nVQKGN9hqwtcg5XjGbYyX8xzfR0aaTIEiLNZuZgwk"
    );
    upsertMetaTag(
      'meta[name="msvalidate.01"]',
      "name",
      "msvalidate.01",
      "3DD20C5692A3D68BDDFFEA861D2C737F"
    );

    // Guarantee Google AdSense script and account meta tag are present in <head> on every route
    upsertMetaTag(
      'meta[name="google-adsense-account"]',
      "name",
      "google-adsense-account",
      "ca-pub-8089523516720577"
    );
    const adsenseSrc =
      "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8089523516720577";
    if (!document.head.querySelector(`script[src*="ca-pub-8089523516720577"]`)) {
      try {
        const adScript = document.createElement("script");
        adScript.async = true;
        adScript.src = adsenseSrc;
        adScript.crossOrigin = "anonymous";
        adScript.onerror = () => {};
        document.head.appendChild(adScript);
      } catch {
        // Ignore in restricted iframe contexts
      }
    }

    const normalizedPath = normalizeCanonicalPath(location.pathname);
    const isKnownRoute =
      KNOWN_EXACT_ROUTES.has(normalizedPath) ||
      KNOWN_DYNAMIC_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix));

    if (!isKnownRoute) {
      const staleCanonical = document.querySelector('link[rel="canonical"]');
      if (staleCanonical) staleCanonical.remove();
      upsertMetaTag('meta[name="robots"]', "name", "robots", "noindex, nofollow");
      upsertMetaTag('meta[name="googlebot"]', "name", "googlebot", "noindex, nofollow");
      upsertMetaTag('meta[name="bingbot"]', "name", "bingbot", "noindex, nofollow");
      setDynamicJsonLd(null);
      return;
    }

    const isReaderSubRoute =
      normalizedPath.startsWith("/ler/") ||
      normalizedPath.startsWith("/leitura/") ||
      /^\/animes\/[^/]+\/manga/.test(normalizedPath) ||
      /^\/webtoon\/[^/]+\/(ep|ler)/.test(normalizedPath);

    const isPrivateRoute = PRIVATE_NOINDEX_PREFIXES.some(
      (prefix) =>
        normalizedPath === prefix ||
        normalizedPath.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`)
    );

    const canonicalPath = resolveCanonicalAlias(normalizedPath);
    const robotsDirective = normalizedPath.startsWith("/admin")
      ? "noindex, nofollow"
      : isPrivateRoute
      ? "noindex, follow"
      : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1";

    const meta = ROUTE_META_MAP[normalizedPath];

    if (meta) {
      const canonicalUrl =
        canonicalPath === "/"
          ? `${CANONICAL_BASE_URL}/`
          : `${CANONICAL_BASE_URL}${canonicalPath}`;
      const jsonLd = meta.schemaType
        ? [
            {
              "@context": "https://schema.org",
              "@type": meta.schemaType,
              name: meta.title,
              description: meta.description,
              url: canonicalUrl,
              inLanguage: "pt-BR",
              isPartOf: {
                "@type": "WebSite",
                name: "Wotho",
                url: `${CANONICAL_BASE_URL}/`,
              },
            },
            ...(meta.breadcrumbName
              ? [
                  buildBreadcrumbSchema(
                    canonicalPath === "/"
                      ? [{ name: "Wotho", path: "/" }]
                      : [
                          { name: "Wotho", path: "/" },
                          { name: meta.breadcrumbName, path: canonicalPath },
                        ]
                  ),
                ]
              : []),
          ]
        : undefined;

      applySeoMetadata({
        title: meta.title,
        description: meta.description,
        canonicalPath,
        robots: robotsDirective,
        ogType: "website",
        ogImage: meta.ogImage || DEFAULT_OG_IMAGE,
        ogImageAlt: meta.title,
        ogVideo: null,
        jsonLd,
      });
    } else {
      // Dynamic detail/utility route: preserve SSR-injected og:image and og:type while detail page hydrates
      const currentTitle = document.title || "Wotho";
      const currentDesc =
        document.querySelector('meta[name="description"]')?.getAttribute("content") ||
        "Explore a Wotho: biblioteca digital, notícias globais, streaming e webtoons.";
      const existingOgImage =
        document.querySelector('meta[property="og:image"]')?.getAttribute("content") ||
        DEFAULT_OG_IMAGE;
      const existingOgType = document
        .querySelector('meta[property="og:type"]')
        ?.getAttribute("content");
      const isVideoWatchRoute =
        /^\/cinema\/[^/]+$/.test(normalizedPath) ||
        (/^\/animes\/[^/]+$/.test(normalizedPath) && !isReaderSubRoute);
      const safeOgType: "website" | "article" | "book" | "video.movie" | "video.tv_show" =
        existingOgType === "video.movie" ||
        existingOgType === "video.tv_show" ||
        existingOgType === "article" ||
        existingOgType === "book"
          ? existingOgType
          : "website";
      applySeoMetadata({
        title: currentTitle,
        description: currentDesc,
        canonicalPath,
        robots: robotsDirective,
        ogType: safeOgType,
        ogImage: existingOgImage,
        ...(isVideoWatchRoute ? {} : { ogVideo: null }),
      });
    }
  }, [location.pathname]);

  return null;
};

export default CanonicalManager;
