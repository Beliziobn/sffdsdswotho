import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Film,
  Tv,
  Bookmark,
  Star,
  Clock,
  Trash2,
  Play,
  ArrowRight,
  LogOut,
  LogIn,
  Check,
  Search,
  X,
  FileText,
  Folder,
  FolderOpen,
  RotateCw,
  HardDrive,
  ExternalLink,
  CheckCircle2,
  Layers,
  Loader2,
  Download,
} from "lucide-react";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";
import { useAuth } from "@/hooks/useAuth";
import { useBooks, usePurchases } from "@/hooks/useCatalog";
import {
  getLocalUserProfile,
  saveUserProfile,
  syncProfileFromCloud,
  getUnifiedUserHistory,
  removeHistoryEntry,
  clearUserHistory,
  getUserSavedCatalog,
  getUserReviewsList,
  UserProfileData,
  UserHistoryEntry,
  HistoryMediaType,
} from "@/lib/userProfileStore";
import {
  getUserDownloads,
  syncDownloadsFromCloud,
  getAllCachedDownloadIds,
  getHotCachedDownloadMedia,
  getOrFetchDownloadMedia,
  preloadDownloadIntoMemory,
  prewarmDownloadFolder,
  markDownloadOpened,
  removeDownloadEntry,
  clearDownloadsHistory,
  executeTrackedDownload,
  formatDownloadBytes,
  groupDownloadsIntoFolders,
  resolveDownloadFolderMetadata,
  runConcurrentBatchDownloads,
  DownloadFolderGroup,
  UserDownloadEntry,
} from "@/lib/downloadsStore";
import {
  notifyDownloadError,
  notifyDownloadSuccess,
} from "@/lib/downloadNotifications";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import OriginalPdfViewer from "@/components/books/OriginalPdfViewer";
import OfflineMediaTheater from "@/components/downloads/OfflineMediaTheater";
import { formatDate } from "@/lib/format";
import { toast } from "sonner";

type ProfileSectionTab =
  | "history"
  | "downloads"
  | "reading"
  | "watching"
  | "saved"
  | "reviews"
  | "settings";

type DownloadsFilterMode =
  | "all"
  | "serie"
  | "anime"
  | "filme"
  | "manga_webtoon"
  | "livro"
  | "in_progress";

const TYPE_LABELS: Record<HistoryMediaType, string> = {
  book: "Livro",
  cinema: "Cinema & Série",
  anime: "Anime",
  manga: "Mangá",
  webtoon: "Webtoon",
  news: "Reportagem",
};

const READER_THEME_CHOICES: Array<{
  id: UserProfileData["preferredReaderTheme"];
  label: string;
  swatch: string;
}> = [
  { id: "light", label: "Papel Claro", swatch: "#FAF9F6" },
  { id: "sepia", label: "Pergaminho Sépia", swatch: "#EFE4CE" },
  { id: "dark", label: "Grafite Escuro", swatch: "#2C2C2E" },
  { id: "oled", label: "Noturno OLED", swatch: "#000000" },
];

function parseGenreTags(raw: string): string[] {
  return String(raw || "")
    .split(/[·,|/]+/)
    .map((t) => t.trim())
    .filter((t, idx, arr) => t.length > 0 && arr.indexOf(t) === idx);
}

function isVideoDownloadEntry(entry: UserDownloadEntry): boolean {
  return (
    Boolean(entry.mimeType?.startsWith("video/")) ||
    /\.(mp4|webm|ts|mkv|m4v)(\?|$)/i.test(entry.fileName || "")
  );
}

const Profile = () => {
  const { user, isAdmin, signOut } = useAuth();
  const { data: books = [] } = useBooks();
  const { data: purchases = [] } = usePurchases();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTabParam = searchParams.get("tab") as ProfileSectionTab | null;
  const validTabs: ProfileSectionTab[] = [
    "history",
    "downloads",
    "reading",
    "watching",
    "saved",
    "reviews",
    "settings",
  ];
  const [activeTab, setActiveTab] = useState<ProfileSectionTab>(
    initialTabParam && validTabs.includes(initialTabParam) ? initialTabParam : "history"
  );
  const [historyFilter, setHistoryFilter] = useState<HistoryMediaType | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [downloadsFilter, setDownloadsFilter] = useState<DownloadsFilterMode>("all");
  const [downloadsSearch, setDownloadsSearch] = useState("");
  const [selectedFolderKey, setSelectedFolderKey] = useState<string | null>(
    () => searchParams.get("folder")
  );
  const [selectedSeasonTab, setSelectedSeasonTab] = useState<number | "all">("all");
  const [highlightedDownloadId, setHighlightedDownloadId] = useState<string | null>(
    () => searchParams.get("item")
  );
  const [cachedDownloadIds, setCachedDownloadIds] = useState<Set<string>>(new Set());
  const [openingDownloadId, setOpeningDownloadId] = useState<string | null>(null);
  const [redownloadingIds, setRedownloadingIds] = useState<string[]>([]);
  const [isBatchRedownloading, setIsBatchRedownloading] = useState(false);
  const [viewerState, setViewerState] = useState<{
    entry: UserDownloadEntry;
    blob: Blob | null;
    streamUrl?: string | null;
    isHlsStream?: boolean;
  } | null>(null);
  const [isLoadingTheaterEntry, setIsLoadingTheaterEntry] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const openRequestSeqRef = useRef(0);
  const deferredMarkTimerRef = useRef<number | null>(null);

  const [profile, setProfile] = useState<UserProfileData>(() => getLocalUserProfile(user));
  const [editName, setEditName] = useState(profile.displayName);
  const [editBio, setEditBio] = useState(profile.bio);
  const [editAvatar, setEditAvatar] = useState(profile.avatarUrl);
  const [editTags, setEditTags] = useState<string[]>(() => parseGenreTags(profile.favoriteGenres));
  const [tagDraft, setTagDraft] = useState("");
  const [editLang, setEditLang] = useState<"pt" | "en">(profile.preferredLanguage);
  const [editTheme, setEditTheme] = useState<UserProfileData["preferredReaderTheme"]>(
    profile.preferredReaderTheme
  );
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    document.title = "Meu Perfil — Wotho";
  }, []);

  useEffect(() => {
    const tabParam = searchParams.get("tab") as ProfileSectionTab | null;
    const folderParam = searchParams.get("folder");
    const itemParam = searchParams.get("item");
    if (tabParam && validTabs.includes(tabParam) && tabParam !== activeTab) {
      setActiveTab(tabParam);
    }
    if (folderParam !== selectedFolderKey) {
      setSelectedFolderKey(folderParam);
      setSelectedSeasonTab("all");
    }
    if (itemParam) {
      setHighlightedDownloadId(itemParam);
    }
  }, [searchParams]);

  const handleSelectTab = (tab: ProfileSectionTab) => {
    setActiveTab(tab);
    if (tab !== "downloads") {
      setSelectedFolderKey(null);
      setHighlightedDownloadId(null);
    }
    setSearchParams(tab === "history" ? {} : { tab }, { replace: true });
  };

  const handleSelectFolder = (folderKey: string | null) => {
    setSelectedFolderKey(folderKey);
    setSelectedSeasonTab("all");
    setHighlightedDownloadId(null);
    const nextParams: Record<string, string> = { tab: "downloads" };
    if (folderKey) nextParams.folder = folderKey;
    setSearchParams(nextParams, { replace: true });
  };

  useEffect(() => {
    const next = getLocalUserProfile(user);
    setProfile(next);
    setEditName(next.displayName);
    setEditBio(next.bio);
    setEditAvatar(next.avatarUrl);
    setEditTags(parseGenreTags(next.favoriteGenres));
    setEditLang(next.preferredLanguage);
    setEditTheme(next.preferredReaderTheme);
    if (user) {
      void syncProfileFromCloud();
      void syncDownloadsFromCloud();
    }
  }, [user]);

  useEffect(() => {
    const handleSync = () => {
      const next = getLocalUserProfile(user);
      setProfile(next);
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener("worscoi_history_updated", handleSync);
    window.addEventListener("worscoi_downloads_updated", handleSync);
    window.addEventListener("worscoi_profile_updated", handleSync);
    window.addEventListener("worscoi_watchlist_updated", handleSync);
    window.addEventListener("worscoi_reviews_updated", handleSync);
    return () => {
      window.removeEventListener("worscoi_history_updated", handleSync);
      window.removeEventListener("worscoi_downloads_updated", handleSync);
      window.removeEventListener("worscoi_profile_updated", handleSync);
      window.removeEventListener("worscoi_watchlist_updated", handleSync);
      window.removeEventListener("worscoi_reviews_updated", handleSync);
    };
  }, [user]);

  const allHistory = useMemo(() => {
    void refreshTick;
    return getUnifiedUserHistory(books);
  }, [books, refreshTick]);

  const savedCatalog = useMemo(() => {
    void refreshTick;
    return getUserSavedCatalog(user?.id, books);
  }, [user?.id, books, refreshTick]);

  const userReviews = useMemo(() => {
    void refreshTick;
    return getUserReviewsList(user?.id, profile.displayName);
  }, [user?.id, profile.displayName, refreshTick]);

  const readingHistory = useMemo(
    () => allHistory.filter((item) => item.type === "book" || item.type === "webtoon" || item.type === "manga"),
    [allHistory]
  );

  const watchingHistory = useMemo(
    () => allHistory.filter((item) => item.type === "cinema" || item.type === "anime"),
    [allHistory]
  );

  const downloads = useMemo(() => {
    void refreshTick;
    return getUserDownloads();
  }, [refreshTick]);

  const [recentlyFinishedMap, setRecentlyFinishedMap] = useState<Record<string, number>>({});

  useEffect(() => {
    const now = Date.now();
    const newlyCompleted: Record<string, number> = {};
    for (const d of downloads) {
      if (d.status === "completed") {
        const ageMs = now - new Date(d.downloadedAt).getTime();
        if (ageMs >= 0 && ageMs < 12000 && !recentlyFinishedMap[d.id]) {
          newlyCompleted[d.id] = now;
        }
      }
    }
    if (Object.keys(newlyCompleted).length > 0) {
      setRecentlyFinishedMap((prev) => ({ ...prev, ...newlyCompleted }));
    }
  }, [downloads]);

  useEffect(() => {
    const activeEntries = Object.entries(recentlyFinishedMap);
    if (activeEntries.length === 0) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setRecentlyFinishedMap((prev) => {
        const next: Record<string, number> = {};
        for (const [id, ts] of Object.entries(prev)) {
          if (now - ts < 12000) next[id] = ts;
        }
        return next;
      });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [recentlyFinishedMap]);

  useEffect(() => {
    let active = true;
    getAllCachedDownloadIds().then((ids) => {
      if (active) setCachedDownloadIds(ids);
    });
    return () => {
      active = false;
    };
  }, [downloads, refreshTick]);

  const inProgressDownloads = useMemo(
    () => downloads.filter((d) => d.status === "in_progress"),
    [downloads]
  );

  const aggregateTransferProgress = useMemo(() => {
    if (inProgressDownloads.length === 0) return 100;
    const sum = inProgressDownloads.reduce((acc, d) => acc + (d.progressPercent ?? 12), 0);
    return Math.max(5, Math.min(99, Math.round(sum / inProgressDownloads.length)));
  }, [inProgressDownloads]);

  const downloadsStats = useMemo(() => {
    const completed = downloads.filter((d) => d.status === "completed");
    const offlineCount = downloads.filter((d) => cachedDownloadIds.has(d.id)).length;
    const totalBytes = completed.reduce((acc, d) => acc + (d.fileSizeBytes || 0), 0);
    return {
      total: downloads.length,
      inProgressCount: inProgressDownloads.length,
      completedCount: completed.length,
      offlineCount,
      totalBytesFormatted: totalBytes > 0 ? formatDownloadBytes(totalBytes) : "—",
    };
  }, [downloads, inProgressDownloads.length, cachedDownloadIds]);

  const downloadFolders = useMemo(
    () => groupDownloadsIntoFolders(downloads, cachedDownloadIds),
    [downloads, cachedDownloadIds]
  );

  const activeFolder: DownloadFolderGroup | null = useMemo(() => {
    if (!selectedFolderKey) return null;
    return downloadFolders.find((f) => f.folderKey === selectedFolderKey) || null;
  }, [downloadFolders, selectedFolderKey]);

  // Pre-warm first files when entering a folder so Play/Abrir is instant
  useEffect(() => {
    if (activeTab === "downloads" && activeFolder?.entries?.length) {
      prewarmDownloadFolder(activeFolder.entries, 2);
    }
  }, [activeTab, activeFolder?.folderKey]);

  // Deep-link scroll, season auto-focus & optional 1-click autoplay from notification
  useEffect(() => {
    if (activeTab !== "downloads" || !highlightedDownloadId) return;
    const targetEntry = downloads.find((d) => d.id === highlightedDownloadId);
    if (targetEntry) {
      const meta = resolveDownloadFolderMetadata(targetEntry);
      if (meta.seasonNumber !== null && activeFolder?.seasons.length) {
        setSelectedSeasonTab(meta.seasonNumber);
      }
      if (searchParams.get("autoplay") === "1" && targetEntry.status === "completed") {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete("autoplay");
        setSearchParams(nextParams, { replace: true });
        void handleOpenDownloadedFile(targetEntry);
      }
    }
    const scrollTimer = window.setTimeout(() => {
      const el = document.getElementById(`download-entry-${highlightedDownloadId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 140);
    const clearTimer = window.setTimeout(() => {
      setHighlightedDownloadId(null);
    }, 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [activeTab, highlightedDownloadId, activeFolder?.folderKey, downloads, searchParams]);

  const filteredFolders = useMemo(() => {
    return downloadFolders.filter((folder) => {
      if (downloadsFilter === "serie" && folder.folderKind !== "serie") return false;
      if (downloadsFilter === "anime" && folder.folderKind !== "anime") return false;
      if (downloadsFilter === "filme" && folder.folderKind !== "filme") return false;
      if (
        downloadsFilter === "manga_webtoon" &&
        folder.folderKind !== "manga" &&
        folder.folderKind !== "webtoon"
      ) {
        return false;
      }
      if (downloadsFilter === "livro" && folder.folderKind !== "livro") return false;
      if (downloadsFilter === "in_progress" && folder.inProgressCount === 0) return false;
      if (downloadsSearch.trim()) {
        const q = downloadsSearch.toLowerCase().trim();
        const matchesFolder =
          folder.folderTitle.toLowerCase().includes(q) ||
          (folder.author || "").toLowerCase().includes(q) ||
          folder.kindLabel.toLowerCase().includes(q);
        const matchesChild = folder.entries.some(
          (e) =>
            e.title.toLowerCase().includes(q) ||
            e.fileName.toLowerCase().includes(q)
        );
        return matchesFolder || matchesChild;
      }
      return true;
    });
  }, [downloadFolders, downloadsFilter, downloadsSearch]);

  const viewerFolder = useMemo(() => {
    if (!viewerState) return activeFolder;
    const meta = resolveDownloadFolderMetadata(viewerState.entry);
    return (
      downloadFolders.find((f) => f.folderKey === meta.folderKey) || activeFolder
    );
  }, [viewerState, downloadFolders, activeFolder]);

  const filteredHistory = useMemo(() => {
    return allHistory.filter((item) => {
      if (historyFilter !== "all" && item.type !== historyFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        return (
          item.title.toLowerCase().includes(q) ||
          (item.subtitle || "").toLowerCase().includes(q) ||
          (item.detailLabel || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allHistory, historyFilter, searchQuery]);

  const commitDraftTag = (rawValue: string) => {
    const additions = parseGenreTags(rawValue);
    if (additions.length === 0) return editTags;
    const merged = [...editTags];
    for (const tag of additions) {
      if (!merged.some((t) => t.toLowerCase() === tag.toLowerCase()) && merged.length < 12) {
        merged.push(tag);
      }
    }
    setEditTags(merged);
    setTagDraft("");
    return merged;
  };

  const handleTagInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commitDraftTag(tagDraft);
    } else if (e.key === "Backspace" && !tagDraft && editTags.length > 0) {
      setEditTags((prev) => prev.slice(0, -1));
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    try {
      const finalTags = tagDraft.trim() ? commitDraftTag(tagDraft) : editTags;
      const updated = await saveUserProfile(
        {
          displayName: editName,
          bio: editBio,
          avatarUrl: editAvatar,
          favoriteGenres: finalTags.join(" · "),
          preferredLanguage: editLang,
          preferredReaderTheme: editTheme,
        },
        user
      );
      setProfile(updated);
      setEditTags(parseGenreTags(updated.favoriteGenres));
      toast.success("Alterações guardadas.");
    } catch {
      toast.error("Não foi possível atualizar o perfil.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleRemoveEntry = async (entryId: string, title: string) => {
    await removeHistoryEntry(entryId);
    setRefreshTick((t) => t + 1);
    toast.success(`"${title}" removido do histórico.`);
  };

  const handleClearHistory = () => {
    clearUserHistory(historyFilter);
    setRefreshTick((t) => t + 1);
    toast.success(
      historyFilter === "all"
        ? "Histórico limpo."
        : `Histórico de ${TYPE_LABELS[historyFilter]} limpo.`
    );
  };

  const handleLogout = async () => {
    await signOut();
    toast.success("Sessão encerrada com sucesso.");
    navigate("/");
  };

  const scheduleDeferredMarkOpened = (downloadId: string) => {
    if (deferredMarkTimerRef.current) {
      window.clearTimeout(deferredMarkTimerRef.current);
    }
    deferredMarkTimerRef.current = window.setTimeout(() => {
      markDownloadOpened(downloadId);
      setRefreshTick((t) => t + 1);
      deferredMarkTimerRef.current = null;
    }, 280);
  };

  const handleOpenDownloadedFile = async (entry: UserDownloadEntry) => {
    const seq = ++openRequestSeqRef.current;

    // Path 1: Instant 0ms synchronous hit from in-memory hot cache
    const hot = getHotCachedDownloadMedia(entry.id);
    if (hot) {
      setOpeningDownloadId(null);
      setIsLoadingTheaterEntry(false);
      setViewerState({ entry, blob: hot.blob, streamUrl: null });
      scheduleDeferredMarkOpened(entry.id);
      return;
    }

    // Path 2: Optimistic instant modal open while reading IndexedDB Blob (~5-15ms) or preparing direct stream
    setOpeningDownloadId(entry.id);
    setIsLoadingTheaterEntry(true);
    setViewerState({ entry, blob: null, streamUrl: null });

    try {
      const media = await getOrFetchDownloadMedia(entry);
      if (openRequestSeqRef.current !== seq) return;
      setViewerState({
        entry,
        blob: media.blob,
        streamUrl: media.streamUrl || null,
        isHlsStream: Boolean(media.isHlsStream),
      });
      setIsLoadingTheaterEntry(false);
      setOpeningDownloadId(null);
      scheduleDeferredMarkOpened(entry.id);
    } catch {
      if (openRequestSeqRef.current !== seq) return;
      setViewerState(null);
      setIsLoadingTheaterEntry(false);
      setOpeningDownloadId(null);
      toast.error("Não foi possível abrir o arquivo agora. Tente baixar novamente.", {
        duration: 5000,
      });
    }
  };

  const handleOpenFolderPrimaryEntry = (folder: DownloadFolderGroup) => {
    const completed = folder.entries.find((e) => e.status === "completed");
    if (completed) {
      void handleOpenDownloadedFile(completed);
    } else {
      handleSelectFolder(folder.folderKey);
    }
  };

  const handleRedownloadEntry = async (
    entry: UserDownloadEntry,
    silentToast = false
  ) => {
    if (redownloadingIds.includes(entry.id)) return;
    setRedownloadingIds((prev) => (prev.includes(entry.id) ? prev : [...prev, entry.id]));
    try {
      if (entry.type === "book" || entry.type === "pdf" || entry.type === "article") {
        const matchedBook = books.find((b) => String(b.id) === String(entry.itemId));
        const { downloadRealBook } = await import("@/lib/mediaDownloaders");
        const newEntry = await downloadRealBook({
          book: matchedBook
            ? {
                id: String(matchedBook.id),
                title: matchedBook.title,
                author: matchedBook.author,
                category: matchedBook.category,
                description: matchedBook.description,
                cover_url: matchedBook.cover_url,
                pdf_url: (matchedBook as any).pdf_url,
                download_url: (matchedBook as any).download_url,
              }
            : {
                id: String(entry.itemId),
                title: entry.title,
                author: entry.author,
                category: entry.category,
                cover_url: entry.cover,
                download_url: entry.downloadUrl,
              },
        });
        if (!silentToast) notifyDownloadSuccess(newEntry);
        return;
      }

      if (entry.type === "cinema") {
        const { CINEMA_CATALOG } = await import("@/lib/cinema");
        const { downloadRealCinemaVideo } = await import("@/lib/mediaDownloaders");
        const lang: "pt" | "en" = entry.itemId.endsWith("-en") ? "en" : "pt";
        const seriesMatch = entry.itemId.match(/^(.*)-s(\d+)e(\d+)-(pt|en)$/);
        const baseId = seriesMatch ? seriesMatch[1] : entry.itemId.replace(/-(pt|en)$/, "");
        const cinemaItem = CINEMA_CATALOG.find((c) => c.id === baseId);
        if (cinemaItem) {
          const newEntry = await downloadRealCinemaVideo({
            item: cinemaItem,
            language: lang,
            seasonNumber: seriesMatch ? parseInt(seriesMatch[2], 10) : 1,
            episodeNumber: seriesMatch ? parseInt(seriesMatch[3], 10) : 1,
          });
          if (!silentToast) notifyDownloadSuccess(newEntry);
          return;
        }
      }

      if (entry.type === "anime") {
        const { ANIMES_DATA } = await import("@/lib/animes");
        const { downloadRealAnimeEpisode } = await import("@/lib/mediaDownloaders");
        const animeMatch = entry.itemId.match(/^(.*)-s(\d+)e(\d+)-([a-z]+)-(\d+)$/i);
        if (animeMatch) {
          const [, animeId, sNumStr, eNumStr, dubCode, dubType] = animeMatch;
          const anime = ANIMES_DATA.find((a) => a.id === animeId);
          const sNum = parseInt(sNumStr, 10);
          const eNum = parseInt(eNumStr, 10);
          const season = anime?.seasons.find((s) => s.seasonNumber === sNum) || anime?.seasons[0];
          const episode =
            season?.episodes.find((e) => e.number === eNum) ||
            anime?.episodes.find((e) => e.number === eNum);
          if (anime && season && episode) {
            const newEntry = await downloadRealAnimeEpisode({
              anime,
              season,
              episode,
              dubId: `${dubCode}:${dubType}`,
            });
            if (!silentToast) notifyDownloadSuccess(newEntry);
            return;
          }
        }
      }

      if (
        (entry.type === "manga" || entry.type === "webtoon" || entry.type === "cinema" || entry.type === "anime") &&
        !entry.downloadUrl
      ) {
        if (!silentToast) {
          toast.info("Abra a página da obra para iniciar um novo download atualizado.", {
            duration: 5000,
          });
          if (entry.openHref) navigate(entry.openHref);
        }
        return;
      }

      const newEntry = await executeTrackedDownload({
        itemId: entry.itemId,
        type: entry.type,
        title: entry.title,
        author: entry.author,
        category: entry.category,
        cover: entry.cover,
        sourceUrl: entry.downloadUrl,
        openHref: entry.openHref,
        fileName: entry.fileName,
        mimeType: entry.mimeType,
        expectedFileSizeFormatted: entry.fileSizeFormatted,
        seriesId: entry.seriesId,
        seriesTitle: entry.seriesTitle,
        mediaKind: entry.mediaKind,
        seasonNumber: entry.seasonNumber,
        episodeNumber: entry.episodeNumber,
        episodeTitle: entry.episodeTitle,
      });
      if (!silentToast) notifyDownloadSuccess(newEntry);
    } catch (err) {
      if (!silentToast) {
        notifyDownloadError(err, "Erro ao transferir o arquivo novamente.");
      } else {
        throw err;
      }
    } finally {
      setRedownloadingIds((prev) => prev.filter((id) => id !== entry.id));
    }
  };

  const handleBatchRedownloadFolder = async (folder: DownloadFolderGroup) => {
    if (isBatchRedownloading || folder.entries.length === 0) return;
    setIsBatchRedownloading(true);
    const total = folder.entries.length;
    const toastId = toast.loading(
      `Baixando ${total} ${total === 1 ? "arquivo" : "arquivos"} da pasta "${folder.folderTitle}" ao mesmo tempo...`
    );
    let completed = 0;

    try {
      const { succeeded } = await runConcurrentBatchDownloads(
        folder.entries,
        async (entry) => {
          await handleRedownloadEntry(entry, true);
          completed++;
          toast.loading(
            `Baixando ${total} arquivos simultaneamente (${completed}/${total})...`,
            { id: toastId }
          );
          return entry;
        },
        { concurrency: 3 }
      );
      toast.success(
        `${succeeded.length} ${succeeded.length === 1 ? "arquivo baixado" : "arquivos baixados"} com sucesso!`,
        { id: toastId }
      );
    } finally {
      setIsBatchRedownloading(false);
    }
  };

  const handleRemoveDownload = async (entry: UserDownloadEntry) => {
    await removeDownloadEntry(entry.id);
    setRefreshTick((t) => t + 1);
    toast.success(`"${entry.title}" removido dos downloads.`, { duration: 5000 });
  };

  const handleRemoveFolder = async (folder: DownloadFolderGroup) => {
    for (const entry of folder.entries) {
      await removeDownloadEntry(entry.id);
    }
    setRefreshTick((t) => t + 1);
    handleSelectFolder(null);
    toast.success(`Pasta "${folder.folderTitle}" removida.`, { duration: 5000 });
  };

  const handleClearDownloads = async () => {
    await clearDownloadsHistory();
    setRefreshTick((t) => t + 1);
    handleSelectFolder(null);
    toast.success("Histórico de downloads e cache local limpos.", { duration: 5000 });
  };

  const initials = useMemo(() => {
    const parts = (profile.displayName || "Leitor Wotho").trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return (parts[0]?.slice(0, 2) || "LW").toUpperCase();
  }, [profile.displayName]);

  const formatRelativeTime = (iso: string) => {
    try {
      const diffMs = Date.now() - new Date(iso).getTime();
      const mins = Math.max(1, Math.floor(diffMs / 60000));
      if (mins < 60) return `Há ${mins} min`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `Há ${hours}h`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `Há ${days} dia${days > 1 ? "s" : ""}`;
      return formatDate(iso);
    } catch {
      return "Recente";
    }
  };

  const renderHistoryCard = (entry: UserHistoryEntry) => {
    const isVideo = entry.type === "cinema" || entry.type === "anime";
    return (
      <div
        key={entry.id}
        className="group flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-5 sm:px-6 py-4 transition-colors hover:bg-[#FAFAFC] dark:hover:bg-white/[0.02]"
      >
        <div className="flex items-start sm:items-center gap-4 min-w-0 flex-1">
          <Link
            to={entry.href}
            className="relative w-14 h-20 shrink-0 overflow-hidden rounded-lg border border-black/[0.065] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E]"
          >
            {entry.cover ? (
              <img
                src={entry.cover}
                alt={entry.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#86868B]">
                {isVideo ? <Film className="w-4 h-4" /> : <BookOpen className="w-4 h-4" />}
              </div>
            )}
          </Link>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#86868B]">
              <span>{TYPE_LABELS[entry.type]}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatRelativeTime(entry.timestamp)}</span>
              {entry.detailLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">
                    {entry.detailLabel}
                  </span>
                </>
              )}
            </div>

            <Link
              to={entry.href}
              className="block text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] hover:opacity-70 transition-opacity truncate"
            >
              {entry.title}
            </Link>

            {entry.subtitle && (
              <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                {entry.subtitle}
              </p>
            )}

            {typeof entry.progressPercent === "number" && (
              <div className="pt-1.5 max-w-xs flex items-center gap-3">
                <Progress
                  value={Math.max(4, Math.min(100, entry.progressPercent))}
                  className="h-1.5 flex-1 bg-[#EFEFF2] dark:bg-[#2C2C2E]"
                  indicatorClassName="bg-[#1D1D1F] dark:bg-[#F5F5F7]"
                />
                <span className="text-[11px] font-mono text-[#86868B] tabular-nums shrink-0">
                  {entry.progressPercent}%
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
          <Link
            to={entry.href}
            className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0"
          >
            {isVideo ? (
              <>
                <Play className="w-3 h-3" />
                Continuar
              </>
            ) : (
              <>
                <BookOpen className="w-3 h-3" />
                Continuar
              </>
            )}
          </Link>
          <button
            type="button"
            onClick={() => handleRemoveEntry(entry.id, entry.title)}
            title="Remover do histórico"
            aria-label={`Remover ${entry.title} do histórico`}
            className="h-8 w-8 inline-flex items-center justify-center rounded-full text-[#86868B] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const navTabs: Array<{
    id: ProfileSectionTab;
    label: string;
    count?: number;
  }> = [
    { id: "history", label: "Histórico", count: allHistory.length },
    {
      id: "downloads",
      label: downloadsStats.inProgressCount > 0 ? "Downloads · Ativo" : "Downloads",
      count: downloads.length,
    },
    { id: "reading", label: "Leituras", count: readingHistory.length },
    { id: "watching", label: "Cinema", count: watchingHistory.length },
    { id: "saved", label: "Estante", count: savedCatalog.length + purchases.length },
    { id: "reviews", label: "Avaliações", count: userReviews.length },
    { id: "settings", label: "Preferências" },
  ];

  const shelfTotalCount = savedCatalog.length + purchases.length + userReviews.length;

  return (
    <div className="min-h-screen bg-[#F5F5F7] dark:bg-[#141416] text-[#1D1D1F] dark:text-[#F5F5F7] flex flex-col">
      <Navigation variant="dark" />

      <main className="flex-1 w-full max-w-[980px] mx-auto px-5 sm:px-6 pt-28 pb-20">
        {/* 1. HERO IDENTITY & METRICS CARD */}
        <header className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] p-6 sm:p-8 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] mb-5">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="flex items-start sm:items-center gap-5 sm:gap-6 min-w-0">
              <div className="relative h-[72px] w-[72px] sm:h-[76px] sm:w-[76px] rounded-full overflow-hidden border border-black/[0.065] dark:border-white/[0.1] bg-[#F5F5F7] dark:bg-[#2C2C2E] flex items-center justify-center shrink-0">
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = "none";
                    }}
                  />
                ) : (
                  <span className="text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] select-none">
                    {initials}
                  </span>
                )}
              </div>

              <div className="min-w-0">
                <h1 className="text-2xl sm:text-[34px] font-semibold tracking-[-0.035em] leading-[1.1] text-[#1D1D1F] dark:text-[#F5F5F7] text-balance">
                  {profile.displayName}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleSelectTab("settings")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0"
              >
                Editar Perfil
              </button>

              {isAdmin && (
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0"
                >
                  Painel Editorial
                </Link>
              )}

              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[13px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              ) : (
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-[13px] font-medium hover:bg-[#333336] dark:hover:bg-[#E5E5EA] transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Iniciar Sessão
                </Link>
              )}
            </div>
          </div>

          {/* 5 Clean Metrics — 2 lines only (Value + Concise Label) */}
          <div className="mt-7 pt-6 border-t border-black/[0.065] dark:border-white/[0.08] grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              { tab: "history" as const, value: allHistory.length, label: "Histórico" },
              { tab: "downloads" as const, value: downloadsStats.total, label: "Downloads" },
              { tab: "reading" as const, value: readingHistory.length, label: "Leituras" },
              { tab: "watching" as const, value: watchingHistory.length, label: "Cinema" },
              { tab: "saved" as const, value: shelfTotalCount, label: "Estante" },
            ].map((metric) => (
              <button
                key={metric.tab}
                type="button"
                onClick={() => handleSelectTab(metric.tab)}
                className="flex flex-col items-start gap-0.5 text-left group rounded-lg p-1 -m-1 hover:bg-[#F5F5F7]/70 dark:hover:bg-white/[0.03] transition-colors"
              >
                <span className="text-[26px] font-semibold tracking-[-0.03em] leading-[1.15] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                  {metric.value}
                </span>
                <span className="text-xs font-medium text-[#86868B] group-hover:text-[#1D1D1F] dark:group-hover:text-[#F5F5F7] transition-colors">
                  {metric.label}
                </span>
              </button>
            ))}
          </div>
        </header>

        {/* 2. SEGMENTED CONTROL NAVIGATION (Zero Scrollbar) */}
        <nav
          aria-label="Seções do Perfil"
          className="flex items-center bg-[#EFEFF2] dark:bg-[#2C2C2E] p-1 rounded-[14px] mb-7 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {navTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`flex-1 min-w-fit whitespace-nowrap shrink-0 px-3.5 py-2 text-[13px] font-medium rounded-[10px] transition-all duration-200 text-center ${
                  active
                    ? "bg-white dark:bg-[#1C1C1E] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-[0_1px_3px_rgba(0,0,0,0.08),0_1px_1px_rgba(0,0,0,0.04)]"
                    : "text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                }`}
              >
                {tab.label}
                {typeof tab.count === "number" && (
                  <span className="ml-1 text-[11px] font-normal text-[#86868B] tabular-nums">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* 3. TAB: HISTÓRICO */}
        {activeTab === "history" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="mb-5">
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Histórico
              </h2>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-1 flex-wrap">
                {[
                  { id: "all" as const, label: "Todos" },
                  { id: "book" as const, label: "Livros" },
                  { id: "cinema" as const, label: "Filmes & Séries" },
                  { id: "anime" as const, label: "Animes" },
                  { id: "manga" as const, label: "Mangás" },
                  { id: "webtoon" as const, label: "Webtoons" },
                  { id: "news" as const, label: "Notícias" },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setHistoryFilter(f.id)}
                    className={`px-3 py-1.5 text-[13px] font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                      historyFilter === f.id
                        ? "bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F]"
                        : "text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5">
                <div className="relative flex-1 sm:w-60">
                  <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#86868B] pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar..."
                    className="w-full bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-full pl-9 pr-8 py-2 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] outline-none focus:border-black/20 dark:focus:border-white/25 focus:ring-2 focus:ring-black/[0.06]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Limpar busca"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {filteredHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Limpar
                  </button>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden">
              {filteredHistory.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                    <Clock className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Nenhum registo encontrado
                  </h3>
                  <p className="text-[13px] text-[#86868B] mt-1 max-w-sm mx-auto">
                    Os itens aparecerão automaticamente aqui conforme as suas leituras e reproduções.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                    <Link
                      to="/livros"
                      className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                    >
                      Explorar Livros
                    </Link>
                    <Link
                      to="/cinema"
                      className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                    >
                      Explorar Cinema
                    </Link>
                    <Link
                      to="/animes"
                      className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                    >
                      Explorar Animes
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                  {filteredHistory.map(renderHistoryCard)}
                </div>
              )}
            </div>
          </motion.section>
        )}

        {/* 4. TAB: DOWNLOADS (Organized Folder -> Season -> Episode Workspace) */}
        {activeTab === "downloads" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 mb-5">
              <div className="flex items-center gap-3">
                <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Downloads
                </h2>
                <span className="text-xs text-[#86868B] tabular-nums">
                  {downloadFolders.length}{" "}
                  {downloadFolders.length === 1 ? "pasta" : "pastas"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#86868B] tabular-nums">
                <span>
                  <strong className="text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold">
                    {downloadsStats.completedCount}
                  </strong>{" "}
                  concluídos
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold">
                    {downloadsStats.offlineCount}
                  </strong>{" "}
                  offline
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Volume{" "}
                  <strong className="text-[#1D1D1F] dark:text-[#F5F5F7] font-semibold">
                    {downloadsStats.totalBytesFormatted}
                  </strong>
                </span>
              </div>
            </div>

            {/* Active Transfer / Recent Completion Visual Progress Banner */}
            {(inProgressDownloads.length > 0 || Object.keys(recentlyFinishedMap).length > 0) && (
              <div className="mb-4 rounded-[16px] border border-black/[0.065] dark:border-white/[0.08] bg-white dark:bg-[#1C1C1E] p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {inProgressDownloads.length > 0 ? (
                      <>
                        <RotateCw className="w-3.5 h-3.5 animate-spin text-[#1D1D1F] dark:text-[#F5F5F7] shrink-0" />
                        <span>
                          {inProgressDownloads.length === 1
                            ? `Baixando "${inProgressDownloads[0].title}"...`
                            : `Baixando ${inProgressDownloads.length} arquivos...`}
                        </span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                        <span>Download finalizado — organizado na sua pasta e pronto para abrir</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      inProgressDownloads.length > 0
                        ? "text-[#1D1D1F] dark:text-[#F5F5F7]"
                        : "text-[#15803D] dark:text-[#4ADE80]"
                    }`}
                  >
                    {inProgressDownloads.length > 0 ? `${aggregateTransferProgress}%` : "100%"}
                  </span>
                </div>
                <Progress
                  value={inProgressDownloads.length > 0 ? aggregateTransferProgress : 100}
                  aria-label="Progresso geral de downloads"
                  className="h-2 bg-[#EFEFF2] dark:bg-[#2C2C2E]"
                  indicatorClassName={
                    inProgressDownloads.length > 0
                      ? "bg-[#1D1D1F] dark:bg-[#F5F5F7]"
                      : "bg-[#16A34A]"
                  }
                />
              </div>
            )}

            {/* LEVEL 2: INSIDE AN ORGANIZED FOLDER VIEW */}
            {activeFolder ? (
              <div className="space-y-5">
                {/* Folder Breadcrumb & Header Card */}
                <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] p-5 sm:p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                    <button
                      type="button"
                      onClick={() => handleSelectFolder(null)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Todas as Pastas
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeFolder.entries.length > 1 && (
                        <button
                          type="button"
                          disabled={isBatchRedownloading}
                          onClick={() => handleBatchRedownloadFolder(activeFolder)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>
                            {isBatchRedownloading
                              ? "Baixando Todos..."
                              : `Baixar Todos (${activeFolder.entries.length})`}
                          </span>
                        </button>
                      )}
                      {activeFolder.openHref && (
                        <Link
                          to={activeFolder.openHref}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Página no Catálogo
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveFolder(activeFolder)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium text-[#6E6E73] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remover Pasta
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="relative w-16 h-24 sm:w-20 sm:h-28 shrink-0 overflow-hidden rounded-xl border border-black/[0.065] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E]">
                        {activeFolder.cover ? (
                          <img
                            src={activeFolder.cover}
                            alt={activeFolder.folderTitle}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#86868B]">
                            <FolderOpen className="w-6 h-6" />
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#86868B]">
                          <span className="inline-flex items-center gap-1 font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                            <FolderOpen className="w-3.5 h-3.5" />
                            Pasta · {activeFolder.kindLabel}
                          </span>
                          {activeFolder.seasons.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {activeFolder.seasons.length}{" "}
                                {activeFolder.seasons.length === 1
                                  ? "temporada"
                                  : "temporadas"}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {activeFolder.entries.length}{" "}
                            {activeFolder.entries.length === 1
                              ? "arquivo"
                              : activeFolder.seasons.length > 0
                              ? "episódios"
                              : "arquivos"}
                          </span>
                          {activeFolder.totalBytesFormatted !== "—" && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {activeFolder.totalBytesFormatted}
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {activeFolder.folderTitle}
                        </h3>

                        {activeFolder.author && (
                          <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                            {activeFolder.author}
                          </p>
                        )}
                      </div>
                    </div>

                    {activeFolder.completedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleOpenFolderPrimaryEntry(activeFolder)}
                        className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {activeFolder.folderKind === "serie" ||
                        activeFolder.folderKind === "anime"
                          ? "Assistir Episódio"
                          : activeFolder.folderKind === "filme"
                          ? "Assistir Filme"
                          : "Abrir Arquivo"}
                      </button>
                    )}
                  </div>

                  {/* Season Selector Pills (when Series or Anime has seasons) */}
                  {activeFolder.seasons.length > 0 && (
                    <div className="mt-5 pt-4 border-t border-black/[0.065] dark:border-white/[0.08] flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                      <button
                        type="button"
                        onClick={() => setSelectedSeasonTab("all")}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          selectedSeasonTab === "all"
                            ? "bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F]"
                            : "bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white"
                        }`}
                      >
                        Todas as Temporadas ({activeFolder.seasons.length})
                      </button>
                      {activeFolder.seasons.map((season) => (
                        <button
                          key={season.seasonNumber}
                          type="button"
                          onClick={() => setSelectedSeasonTab(season.seasonNumber)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            selectedSeasonTab === season.seasonNumber
                              ? "bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F]"
                              : "bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white"
                          }`}
                        >
                          {season.label} ({season.entries.length})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Organized Season Containers or Flat Chapter/File List inside Folder */}
                {activeFolder.seasons.length > 0 ? (
                  <div className="space-y-4">
                    {activeFolder.seasons
                      .filter(
                        (s) =>
                          selectedSeasonTab === "all" ||
                          s.seasonNumber === selectedSeasonTab
                      )
                      .map((season) => (
                        <div
                          key={season.seasonNumber}
                          className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden"
                        >
                          <div className="px-5 sm:px-6 py-3.5 border-b border-black/[0.065] dark:border-white/[0.08] bg-[#FAFAFC] dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Layers className="w-4 h-4 text-[#6E6E73] dark:text-[#A1A1A6]" />
                              <h4 className="text-sm font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
                                {season.label}
                              </h4>
                            </div>
                            <div className="flex items-center gap-2 text-xs text-[#86868B] tabular-nums">
                              <span>
                                {season.entries.length}{" "}
                                {season.entries.length === 1 ? "episódio" : "episódios"}
                              </span>
                              {season.totalBytes > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatDownloadBytes(season.totalBytes)}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                            {season.entries.map((entry) => {
                              const eMeta = resolveDownloadFolderMetadata(entry);
                              const isCached = cachedDownloadIds.has(entry.id);
                              const isOpening = openingDownloadId === entry.id;
                              const isRedownloading = redownloadingIds.includes(entry.id);
                              const isHighlighted = highlightedDownloadId === entry.id;
                              const progressPct =
                                entry.status === "completed"
                                  ? 100
                                  : Math.max(0, Math.min(99, entry.progressPercent ?? 12));

                              return (
                                <div
                                  key={entry.id}
                                  id={`download-entry-${entry.id}`}
                                  className={`flex flex-col md:flex-row items-start md:items-center justify-between gap-4 px-5 sm:px-6 py-4 transition-colors ${
                                    isHighlighted
                                      ? "bg-emerald-500/[0.07] dark:bg-emerald-400/[0.09] ring-1 ring-inset ring-emerald-500/40"
                                      : "hover:bg-[#FAFAFC] dark:hover:bg-white/[0.02]"
                                  }`}
                                >
                                  <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1 w-full">
                                    <button
                                      type="button"
                                      disabled={isOpening || entry.status === "in_progress"}
                                      onClick={() => handleOpenDownloadedFile(entry)}
                                      className="flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#E8E8ED] dark:hover:bg-[#3A3A3C] transition-colors"
                                      title={`Assistir ${entry.title}`}
                                    >
                                      <span className="text-[11px] font-semibold tabular-nums">
                                        E{String(eMeta.episodeNumber ?? 1).padStart(2, "0")}
                                      </span>
                                      <Play className="w-3 h-3 mt-0.5 opacity-70" />
                                    </button>

                                    <div className="min-w-0 flex-1 space-y-1">
                                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#86868B]">
                                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                                          T{String(eMeta.seasonNumber ?? 1).padStart(2, "0")} · E
                                          {String(eMeta.episodeNumber ?? 1).padStart(2, "0")}
                                        </span>
                                        {eMeta.languageLabel && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>{eMeta.languageLabel}</span>
                                          </>
                                        )}
                                        {isCached && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-[#4ADE80]">
                                              <HardDrive className="w-3 h-3" />
                                              Offline
                                            </span>
                                          </>
                                        )}
                                        {entry.fileSizeFormatted && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="tabular-nums">
                                              {entry.fileSizeFormatted}
                                            </span>
                                          </>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => handleOpenDownloadedFile(entry)}
                                        className="block text-left text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] hover:opacity-70 transition-opacity truncate max-w-full"
                                      >
                                        {eMeta.episodeTitle ||
                                          `Episódio ${eMeta.episodeNumber ?? 1}`}
                                      </button>

                                      <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                                        {entry.fileName}
                                      </p>

                                      {entry.status !== "completed" && (
                                        <div className="pt-1.5 max-w-md flex items-center gap-3">
                                          <Progress
                                            value={
                                              entry.status === "failed"
                                                ? Math.max(8, progressPct)
                                                : progressPct
                                            }
                                            className="h-1.5 flex-1 bg-[#EFEFF2] dark:bg-[#2C2C2E]"
                                            indicatorClassName={
                                              entry.status === "failed"
                                                ? "bg-[#DC2626]"
                                                : "bg-[#1D1D1F] dark:bg-[#F5F5F7]"
                                            }
                                          />
                                          <span className="text-[11px] font-mono tabular-nums text-[#86868B]">
                                            {entry.status === "failed" ? "Falha" : `${progressPct}%`}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 self-end md:self-center shrink-0">
                                    <button
                                      type="button"
                                      disabled={isOpening || entry.status === "in_progress"}
                                      onClick={() => handleOpenDownloadedFile(entry)}
                                      className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-xs font-medium hover:bg-[#333336] dark:hover:bg-[#E5E5EA] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                                    >
                                      <Play className="w-3 h-3 fill-current" />
                                      {isOpening ? "Abrindo..." : "Assistir"}
                                    </button>

                                    <button
                                      type="button"
                                      disabled={isRedownloading || entry.status === "in_progress"}
                                      onClick={() => handleRedownloadEntry(entry)}
                                      title="Baixar arquivo novamente"
                                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                                    >
                                      <RotateCw
                                        className={`w-3 h-3 ${
                                          isRedownloading || entry.status === "in_progress"
                                            ? "animate-spin"
                                            : ""
                                        }`}
                                      />
                                      {entry.status === "failed" ? "Tentar novamente" : "Baixar"}
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleRemoveDownload(entry)}
                                      title="Remover episódio"
                                      aria-label={`Remover ${entry.title}`}
                                      className="h-8 w-8 inline-flex items-center justify-center rounded-full text-[#86868B] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors shrink-0"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                    {activeFolder.looseEntries.map((entry) => {
                      const eMeta = resolveDownloadFolderMetadata(entry);
                      const isCached = cachedDownloadIds.has(entry.id);
                      const isOpening = openingDownloadId === entry.id;
                      const isRedownloading = redownloadingIds.includes(entry.id);
                      const isHighlighted = highlightedDownloadId === entry.id;
                      const isVideo = isVideoDownloadEntry(entry);
                      const progressPct =
                        entry.status === "completed"
                          ? 100
                          : Math.max(0, Math.min(99, entry.progressPercent ?? 12));

                      return (
                        <div
                          key={entry.id}
                          id={`download-entry-${entry.id}`}
                          className={`flex flex-col md:flex-row items-start md:items-center justify-between gap-4 px-5 sm:px-6 py-4 transition-colors ${
                            isHighlighted
                              ? "bg-emerald-500/[0.07] dark:bg-emerald-400/[0.09] ring-1 ring-inset ring-emerald-500/40"
                              : "hover:bg-[#FAFAFC] dark:hover:bg-white/[0.02]"
                          }`}
                        >
                          <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1 w-full">
                            <button
                              type="button"
                              disabled={isOpening || entry.status === "in_progress"}
                              onClick={() => handleOpenDownloadedFile(entry)}
                              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#E8E8ED] dark:hover:bg-[#3A3A3C] transition-colors"
                              title={`Abrir ${entry.title}`}
                            >
                              {isVideo ? (
                                <Play className="w-4 h-4 fill-current" />
                              ) : eMeta.episodeNumber !== null ? (
                                <span className="text-xs font-semibold tabular-nums">
                                  Cap.{eMeta.episodeNumber}
                                </span>
                              ) : (
                                <FileText className="w-4 h-4" />
                              )}
                            </button>

                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-[#86868B]">
                                <span>{eMeta.kindLabel}</span>
                                {eMeta.languageLabel && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{eMeta.languageLabel}</span>
                                  </>
                                )}
                                {isCached && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-[#4ADE80]">
                                      <HardDrive className="w-3 h-3" />
                                      Offline
                                    </span>
                                  </>
                                )}
                                {entry.fileSizeFormatted && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">{entry.fileSizeFormatted}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  {formatRelativeTime(entry.downloadedAt)}
                                </span>
                              </div>

                              <button
                                type="button"
                                onMouseEnter={() => preloadDownloadIntoMemory(entry.id)}
                                onClick={() => handleOpenDownloadedFile(entry)}
                                className="block text-left text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] hover:opacity-70 transition-opacity truncate max-w-full"
                              >
                                {entry.title}
                              </button>

                              <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                                {entry.fileName}
                              </p>

                              {entry.status !== "completed" && (
                                <div className="pt-1.5 max-w-md flex items-center gap-3">
                                  <Progress
                                    value={
                                      entry.status === "failed"
                                        ? Math.max(8, progressPct)
                                        : progressPct
                                    }
                                    className="h-1.5 flex-1 bg-[#EFEFF2] dark:bg-[#2C2C2E]"
                                    indicatorClassName={
                                      entry.status === "failed"
                                        ? "bg-[#DC2626]"
                                        : "bg-[#1D1D1F] dark:bg-[#F5F5F7]"
                                    }
                                  />
                                  <span className="text-[11px] font-mono tabular-nums text-[#86868B]">
                                    {entry.status === "failed" ? "Falha" : `${progressPct}%`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 self-end md:self-center shrink-0">
                            <button
                              type="button"
                              disabled={entry.status === "in_progress"}
                              onMouseEnter={() =>
                                entry.status === "completed" && preloadDownloadIntoMemory(entry.id)
                              }
                              onClick={() => handleOpenDownloadedFile(entry)}
                              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-xs font-medium hover:bg-[#333336] dark:hover:bg-[#E5E5EA] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                            >
                              {isVideo ? (
                                <Play className="w-3 h-3 fill-current" />
                              ) : (
                                <BookOpen className="w-3.5 h-3.5" />
                              )}
                              {isOpening ? "Abrindo..." : isVideo ? "Assistir" : "Abrir"}
                            </button>

                            <button
                              type="button"
                              disabled={isRedownloading || entry.status === "in_progress"}
                              onClick={() => handleRedownloadEntry(entry)}
                              title="Baixar arquivo novamente"
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                            >
                              <RotateCw
                                className={`w-3 h-3 ${
                                  isRedownloading || entry.status === "in_progress"
                                    ? "animate-spin"
                                    : ""
                                }`}
                              />
                              {entry.status === "failed" ? "Tentar novamente" : "Baixar"}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleRemoveDownload(entry)}
                              title="Remover download"
                              aria-label={`Remover ${entry.title}`}
                              className="h-8 w-8 inline-flex items-center justify-center rounded-full text-[#86868B] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* LEVEL 1: ORGANIZED FOLDERS OVERVIEW */
              <>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-4">
                  <div className="flex items-center gap-1 flex-wrap">
                    {[
                      { id: "all" as const, label: "Todas" },
                      { id: "serie" as const, label: "Séries" },
                      { id: "anime" as const, label: "Animes" },
                      { id: "filme" as const, label: "Filmes" },
                      { id: "manga_webtoon" as const, label: "Mangás & Webtoons" },
                      { id: "livro" as const, label: "Livros & PDFs" },
                      {
                        id: "in_progress" as const,
                        label:
                          inProgressDownloads.length > 0
                            ? `Baixando (${inProgressDownloads.length})`
                            : "Em Andamento",
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDownloadsFilter(f.id)}
                        className={`px-3 py-1.5 text-[13px] font-medium rounded-full transition-colors whitespace-nowrap shrink-0 ${
                          downloadsFilter === f.id
                            ? "bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F]"
                            : "text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="relative flex-1 sm:w-60">
                      <Search className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#86868B] pointer-events-none" />
                      <input
                        type="text"
                        value={downloadsSearch}
                        onChange={(e) => setDownloadsSearch(e.target.value)}
                        placeholder="Buscar pasta ou episódio..."
                        className="w-full bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-full pl-9 pr-8 py-2 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] outline-none focus:border-black/20 dark:focus:border-white/25 focus:ring-2 focus:ring-black/[0.06]"
                      />
                      {downloadsSearch && (
                        <button
                          type="button"
                          onClick={() => setDownloadsSearch("")}
                          aria-label="Limpar busca de downloads"
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {downloads.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearDownloads}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium text-[#6E6E73] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Limpar
                      </button>
                    )}
                  </div>
                </div>

                {filteredFolders.length === 0 ? (
                  <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] py-16 px-6 text-center">
                    <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                      <Folder className="w-[18px] h-[18px]" />
                    </div>
                    <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {downloads.length === 0
                        ? "Nenhuma pasta de download ainda"
                        : "Nenhuma pasta corresponde ao filtro"}
                    </h3>
                    <p className="text-[13px] text-[#86868B] mt-1 max-w-md mx-auto">
                      {downloads.length === 0
                        ? "Filmes, séries, animes, mangás e livros baixados são agrupados automaticamente por pasta e temporada aqui."
                        : "Tente limpar a busca ou selecionar outra categoria acima."}
                    </p>
                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                      {downloads.length === 0 ? (
                        <>
                          <Link
                            to="/cinema"
                            className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                          >
                            Explorar Cinema
                          </Link>
                          <Link
                            to="/animes"
                            className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                          >
                            Explorar Animes
                          </Link>
                          <Link
                            to="/livros"
                            className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                          >
                            Explorar Livros
                          </Link>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setDownloadsFilter("all");
                            setDownloadsSearch("");
                          }}
                          className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors whitespace-nowrap"
                        >
                          Mostrar todas as pastas
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredFolders.map((folder) => {
                      const activeItem = folder.entries.find(
                        (e) => e.status === "in_progress"
                      );
                      const primaryCompleted =
                        folder.entries.find((e) => e.status === "completed") || null;
                      const isOpeningPrimary =
                        Boolean(primaryCompleted) &&
                        openingDownloadId === primaryCompleted?.id;
                      const summaryText =
                        folder.seasons.length > 0
                          ? `${folder.seasons.length} ${
                              folder.seasons.length === 1 ? "temporada" : "temporadas"
                            } · ${folder.entries.length} ${
                              folder.entries.length === 1 ? "episódio" : "episódios"
                            }`
                          : folder.folderKind === "manga" || folder.folderKind === "webtoon"
                          ? `${folder.entries.length} ${
                              folder.entries.length === 1 ? "capítulo" : "capítulos"
                            }`
                          : `${folder.entries.length} ${
                              folder.entries.length === 1 ? "arquivo" : "arquivos"
                            }`;

                      return (
                        <div
                          key={folder.folderKey}
                          onMouseEnter={() =>
                            primaryCompleted && preloadDownloadIntoMemory(primaryCompleted.id)
                          }
                          className="group bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] p-4 sm:p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] hover:border-black/[0.14] dark:hover:border-white/[0.18] transition-all flex flex-col justify-between gap-4"
                        >
                          <div className="flex items-start gap-4 min-w-0">
                            <button
                              type="button"
                              onClick={() => handleSelectFolder(folder.folderKey)}
                              className="relative w-16 h-24 shrink-0 overflow-hidden rounded-xl border border-black/[0.065] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E] text-left"
                              title={`Abrir pasta ${folder.folderTitle}`}
                            >
                              {folder.cover ? (
                                <img
                                  src={folder.cover}
                                  alt={folder.folderTitle}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = "none";
                                  }}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[#86868B]">
                                  <FolderOpen className="w-5 h-5" />
                                </div>
                              )}
                            </button>

                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#86868B]">
                                <span className="inline-flex items-center gap-1 font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  <Folder className="w-3 h-3" />
                                  {folder.kindLabel}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{summaryText}</span>
                                {folder.totalBytesFormatted !== "—" && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {folder.totalBytesFormatted}
                                    </span>
                                  </>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => handleSelectFolder(folder.folderKey)}
                                className="block text-left text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7] hover:opacity-75 transition-opacity truncate max-w-full"
                              >
                                {folder.folderTitle}
                              </button>

                              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73] dark:text-[#A1A1A6]">
                                {folder.offlineCount > 0 && (
                                  <span className="inline-flex items-center gap-1 text-[#15803D] dark:text-[#4ADE80]">
                                    <HardDrive className="w-3 h-3" />
                                    {folder.offlineCount} offline
                                  </span>
                                )}
                                {folder.seasons.length > 0 && (
                                  <span className="truncate">
                                    {folder.seasons.map((s) => `T${s.seasonNumber}`).join(" · ")}
                                  </span>
                                )}
                                {!folder.seasons.length && folder.author && (
                                  <span className="truncate">{folder.author}</span>
                                )}
                              </div>

                              {activeItem && (
                                <div className="pt-1 flex items-center gap-2">
                                  <Progress
                                    value={activeItem.progressPercent ?? 12}
                                    className="h-1.5 flex-1 bg-[#EFEFF2] dark:bg-[#2C2C2E]"
                                    indicatorClassName="bg-[#1D1D1F] dark:bg-[#F5F5F7]"
                                  />
                                  <span className="text-[11px] font-mono tabular-nums text-[#86868B]">
                                    {activeItem.progressPercent ?? 12}%
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-3 border-t border-black/[0.055] dark:border-white/[0.07]">
                            <span className="text-[11px] text-[#86868B] tabular-nums">
                              Atualizado {formatRelativeTime(folder.latestDownloadedAt)}
                            </span>

                            <div className="flex items-center gap-2">
                              {primaryCompleted && (
                                <button
                                  type="button"
                                  disabled={isOpeningPrimary}
                                  onMouseEnter={() =>
                                    preloadDownloadIntoMemory(primaryCompleted.id)
                                  }
                                  onClick={() => handleOpenDownloadedFile(primaryCompleted)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-xs font-medium hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0"
                                >
                                  {isVideoDownloadEntry(primaryCompleted) ? (
                                    <Play className="w-3 h-3 fill-current" />
                                  ) : (
                                    <BookOpen className="w-3.5 h-3.5" />
                                  )}
                                  {isOpeningPrimary
                                    ? "Abrindo..."
                                    : isVideoDownloadEntry(primaryCompleted)
                                    ? "Assistir"
                                    : "Abrir"}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleSelectFolder(folder.folderKey)}
                                className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  primaryCompleted
                                    ? "border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C]"
                                    : "bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] hover:opacity-90"
                                }`}
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                Abrir Pasta
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </motion.section>
        )}

        {/* 5. TAB: LEITURAS */}
        {activeTab === "reading" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Leituras
              </h2>
              <Link
                to="/livros"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#EFEFF2] dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0"
              >
                Biblioteca
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden">
              {readingHistory.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                    <BookOpen className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Nenhum registo encontrado
                  </h3>
                  <p className="text-[13px] text-[#86868B] mt-1">
                    Livros, mangás e webtoons em leitura aparecerão aqui.
                  </p>
                  <div className="mt-6">
                    <Link
                      to="/livros"
                      className="inline-flex items-center px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors"
                    >
                      Explorar Livros
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                  {readingHistory.map(renderHistoryCard)}
                </div>
              )}
            </div>
          </motion.section>
        )}

        {/* 6. TAB: CINEMA */}
        {activeTab === "watching" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="flex items-center justify-between gap-4 mb-5">
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Cinema
              </h2>
              <div className="flex items-center gap-2">
                <Link
                  to="/cinema"
                  className="px-3.5 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#EFEFF2] dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0"
                >
                  Cinema
                </Link>
                <Link
                  to="/animes"
                  className="px-3.5 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#EFEFF2] dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0"
                >
                  Animes
                </Link>
              </div>
            </div>

            <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden">
              {watchingHistory.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                    <Tv className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Nenhum registo encontrado
                  </h3>
                  <p className="text-[13px] text-[#86868B] mt-1">
                    Filmes, séries e episódios assistidos aparecerão aqui.
                  </p>
                  <div className="mt-6 flex flex-wrap justify-center gap-2">
                    <Link
                      to="/cinema"
                      className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors"
                    >
                      Ver Filmes & Séries
                    </Link>
                    <Link
                      to="/animes"
                      className="px-4 py-2 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] dark:hover:bg-[#3A3A3C] transition-colors"
                    >
                      Ver Animes
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                  {watchingHistory.map(renderHistoryCard)}
                </div>
              )}
            </div>
          </motion.section>
        )}

        {/* 7. TAB: ESTANTE */}
        {activeTab === "saved" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="space-y-6"
          >
            <div>
              <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] mb-5">
                Estante
              </h2>

              <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] p-6 sm:p-7">
                {savedCatalog.length === 0 ? (
                  <div className="py-10 text-center">
                    <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                      <Bookmark className="w-[18px] h-[18px]" />
                    </div>
                    <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                      Nenhum registo encontrado
                    </h3>
                    <p className="text-[13px] text-[#86868B] mt-1">
                      Obras salvas nos favoritos aparecerão organizadas aqui.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                    {savedCatalog.map((item) => (
                      <Link key={item.id} to={item.href} className="group flex flex-col space-y-2">
                        <div className="aspect-[3/4] w-full overflow-hidden rounded-xl border border-black/[0.065] dark:border-white/[0.08] bg-[#F5F5F7] dark:bg-[#2C2C2E]">
                          {item.cover ? (
                            <img
                              src={item.cover}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#86868B]">
                              <Bookmark className="w-5 h-5" />
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="text-[11px] text-[#86868B]">{item.badge}</p>
                          <h3 className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] group-hover:opacity-70 transition-opacity line-clamp-1">
                            {item.title}
                          </h3>
                          <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] line-clamp-1">
                            {item.subtitle}
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {purchases.length > 0 && (
              <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] p-6 sm:p-7">
                <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] mb-4">
                  Livros na Estante
                </h3>
                <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                  {purchases.map((p) => {
                    const b = books.find((bk) => bk.id === p.book_id);
                    return (
                      <div key={p.id} className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {b?.title ?? "Livro"}
                          </p>
                          <p className="text-xs text-[#6E6E73] dark:text-[#A1A1A6] truncate">
                            {b?.author} · Liberado para leitura gratuita
                          </p>
                        </div>
                        <Link
                          to={`/ler/${p.book_id}`}
                          className="px-4 py-1.5 rounded-full border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
                        >
                          Ler Obra
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.section>
        )}

        {/* 8. TAB: AVALIAÇÕES */}
        {activeTab === "reviews" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] mb-5">
              Avaliações
            </h2>

            <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] overflow-hidden">
              {userReviews.length === 0 ? (
                <div className="py-16 px-6 text-center">
                  <div className="w-10 h-10 rounded-full bg-[#F5F5F7] dark:bg-[#2C2C2E] text-[#86868B] inline-flex items-center justify-center mb-3.5">
                    <Star className="w-[18px] h-[18px]" />
                  </div>
                  <h3 className="text-base font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Nenhum registo encontrado
                  </h3>
                  <p className="text-[13px] text-[#86868B] mt-1">
                    Suas avaliações e críticas publicadas aparecerão aqui.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-black/[0.065] dark:divide-white/[0.08]">
                  {userReviews.map((rev) => {
                    const itemHref =
                      rev.itemType === "anime"
                        ? `/animes/${rev.itemId}`
                        : rev.itemType === "manga"
                        ? `/animes/${rev.itemId}/manga`
                        : rev.itemType === "webtoon"
                        ? `/webtoon/${rev.itemId}`
                        : `/livros/${rev.itemId}`;
                    return (
                      <div key={rev.id} className="px-6 py-5 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs text-[#86868B]">
                            <span className="capitalize">{rev.itemType}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">
                              Nota {rev.rating}/5
                            </span>
                            {rev.statusTag && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{rev.statusTag}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatDate(rev.createdAt)}</span>
                          </div>
                          <Link
                            to={itemHref}
                            className="text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] underline underline-offset-4 hover:opacity-70"
                          >
                            Ver obra
                          </Link>
                        </div>
                        <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {rev.itemTitle}
                        </h3>
                        <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6] leading-relaxed max-w-3xl">
                          {rev.comment}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.section>
        )}

        {/* 9. TAB: PREFERÊNCIAS (Monochrome Spatial Settings) */}
        {activeTab === "settings" && (
          <motion.section
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
          >
            <h2 className="text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] dark:text-[#F5F5F7] mb-5">
              Preferências
            </h2>

            <form onSubmit={handleSaveProfile} className="space-y-5">
              {/* Card 1: Identidade Pública */}
              <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] p-6 sm:p-8 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] space-y-5">
                <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Identidade Pública
                </h3>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-name"
                      className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]"
                    >
                      Nome de Exibição
                    </label>
                    <input
                      id="profile-name"
                      type="text"
                      value={editName}
                      maxLength={100}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Seu nome completo ou apelido"
                      required
                      className="w-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-transparent rounded-[10px] px-3.5 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] outline-none transition-all focus:bg-white dark:focus:bg-[#1C1C1E] focus:border-black/15 dark:focus:border-white/25 focus:ring-2 focus:ring-black/[0.06]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-avatar"
                      className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]"
                    >
                      Foto de Perfil (URL opcional)
                    </label>
                    <input
                      id="profile-avatar"
                      type="url"
                      value={editAvatar}
                      maxLength={1000}
                      onChange={(e) => setEditAvatar(e.target.value)}
                      placeholder="https://..."
                      className="w-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-transparent rounded-[10px] px-3.5 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] outline-none transition-all focus:bg-white dark:focus:bg-[#1C1C1E] focus:border-black/15 dark:focus:border-white/25 focus:ring-2 focus:ring-black/[0.06]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-bio"
                    className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]"
                  >
                    Apresentação
                  </label>
                  <textarea
                    id="profile-bio"
                    rows={3}
                    maxLength={600}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Conte um pouco sobre as suas leituras, filmes e temas favoritos..."
                    className="w-full bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-transparent rounded-[10px] px-3.5 py-2.5 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] outline-none transition-all resize-y min-h-[82px] focus:bg-white dark:focus:bg-[#1C1C1E] focus:border-black/15 dark:focus:border-white/25 focus:ring-2 focus:ring-black/[0.06]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="profile-genres"
                    className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]"
                  >
                    Gêneros & Temas (pressione Enter para adicionar)
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5 bg-[#F5F5F7] dark:bg-[#2C2C2E] border border-transparent rounded-[10px] px-2.5 py-2 transition-all focus-within:bg-white dark:focus-within:bg-[#1C1C1E] focus-within:border-black/15 dark:focus-within:border-white/25 focus-within:ring-2 focus-within:ring-black/[0.06]">
                    {editTags.map((tag, idx) => (
                      <button
                        key={`${tag}-${idx}`}
                        type="button"
                        onClick={() => setEditTags((prev) => prev.filter((_, i) => i !== idx))}
                        title={`Remover ${tag}`}
                        className="inline-flex items-center gap-1.5 bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.1] px-2.5 py-1 rounded-full text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:border-black/20 dark:hover:border-white/25 transition-colors"
                      >
                        <span>{tag}</span>
                        <X className="w-3 h-3 text-[#86868B]" />
                      </button>
                    ))}
                    <input
                      id="profile-genres"
                      type="text"
                      value={tagDraft}
                      maxLength={80}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={handleTagInputKeyDown}
                      onBlur={() => {
                        if (tagDraft.trim()) commitDraftTag(tagDraft);
                      }}
                      placeholder="Adicionar tema..."
                      className="flex-1 min-w-[140px] bg-transparent border-none outline-none px-1.5 py-1 text-[13.5px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B]"
                    />
                  </div>
                </div>
              </div>

              {/* Card 2: Áudio & Leitura */}
              <div className="bg-white dark:bg-[#1C1C1E] border border-black/[0.065] dark:border-white/[0.08] rounded-[20px] p-6 sm:p-8 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.025)] space-y-5">
                <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Áudio & Leitura
                </h3>

                <div className="space-y-2">
                  <label className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                    Idioma Padrão de Cinema & Animes
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      { id: "pt" as const, label: "Português (Dublado PT-BR)" },
                      { id: "en" as const, label: "Áudio Original (Legendado)" },
                    ].map((opt) => {
                      const selected = editLang === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setEditLang(opt.id)}
                          className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-[10px] border text-[13.5px] font-medium text-left transition-all ${
                            selected
                              ? "bg-white dark:bg-[#1C1C1E] border-[#1D1D1F] dark:border-[#F5F5F7] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                              : "bg-[#F5F5F7] dark:bg-[#2C2C2E] border-black/[0.065] dark:border-white/[0.08] text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:border-black/15"
                          }`}
                        >
                          <span>{opt.label}</span>
                          {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-[12.5px] font-medium text-[#6E6E73] dark:text-[#A1A1A6]">
                    Tema do Leitor
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {READER_THEME_CHOICES.map((themeOpt) => {
                      const selected = editTheme === themeOpt.id;
                      return (
                        <button
                          key={themeOpt.id}
                          type="button"
                          onClick={() => setEditTheme(themeOpt.id)}
                          className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-[10px] border text-[13.5px] font-medium text-left transition-all ${
                            selected
                              ? "bg-white dark:bg-[#1C1C1E] border-[#1D1D1F] dark:border-[#F5F5F7] text-[#1D1D1F] dark:text-[#F5F5F7] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                              : "bg-[#F5F5F7] dark:bg-[#2C2C2E] border-black/[0.065] dark:border-white/[0.08] text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:border-black/15"
                          }`}
                        >
                          <span className="truncate">{themeOpt.label}</span>
                          <span
                            aria-hidden="true"
                            className="w-3 h-3 rounded-full border border-black/20 dark:border-white/25 shrink-0"
                            style={{ backgroundColor: themeOpt.swatch }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="pt-1 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => handleSelectTab("history")}
                  className="px-4 py-2.5 rounded-full text-[13px] font-medium text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0"
                >
                  Voltar ao Histórico
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-full bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#1D1D1F] text-[13px] font-medium hover:bg-[#333336] dark:hover:bg-[#E5E5EA] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isSavingProfile ? "A guardar..." : "Guardar Alterações"}
                </button>
              </div>
            </form>
          </motion.section>
        )}
      </main>

      {/* Organized Video Screening Room for Movies, Series & Animes */}
      <OfflineMediaTheater
        open={Boolean(viewerState && isVideoDownloadEntry(viewerState.entry))}
        onOpenChange={(open) => {
          if (!open) {
            openRequestSeqRef.current++;
            setIsLoadingTheaterEntry(false);
            setOpeningDownloadId(null);
            setViewerState(null);
          }
        }}
        entry={viewerState?.entry || null}
        mediaBlob={viewerState?.blob || null}
        streamUrl={viewerState?.streamUrl || null}
        isHlsStream={Boolean(viewerState?.isHlsStream)}
        folder={viewerFolder}
        cachedIds={cachedDownloadIds}
        isLoadingMedia={isLoadingTheaterEntry}
        onSelectEntry={handleOpenDownloadedFile}
        onPreloadEntry={(ep) => preloadDownloadIntoMemory(ep.id)}
      />

      {/* Organized PDF / Book / Manga / Webtoon Offline Reader Modal */}
      <Dialog
        open={Boolean(viewerState && !isVideoDownloadEntry(viewerState.entry))}
        onOpenChange={(open) => {
          if (!open) {
            openRequestSeqRef.current++;
            setIsLoadingTheaterEntry(false);
            setOpeningDownloadId(null);
            setViewerState(null);
          }
        }}
      >
        <DialogContent className="max-w-5xl w-[95vw] h-[90vh] flex flex-col p-0 overflow-hidden gap-0">
          {viewerState && !isVideoDownloadEntry(viewerState.entry) && (
            <>
              <DialogHeader className="px-5 sm:px-6 py-3.5 border-b border-border shrink-0 pr-12 flex-row items-center justify-between gap-3 space-y-0">
                <div className="min-w-0 flex-1">
                  <DialogTitle className="font-display text-base sm:text-lg truncate">
                    {viewerState.entry.title}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground truncate">
                    {viewerState.entry.author ? `${viewerState.entry.author} · ` : ""}
                    {viewerState.entry.fileName}
                    {viewerState.entry.fileSizeFormatted
                      ? ` · ${viewerState.entry.fileSizeFormatted}`
                      : ""}
                  </DialogDescription>
                </div>

                {viewerFolder && viewerFolder.looseEntries.length > 1 && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(() => {
                      const list = viewerFolder.looseEntries.filter(
                        (e) => e.status === "completed"
                      );
                      const idx = list.findIndex((e) => e.id === viewerState.entry.id);
                      const prev = idx > 0 ? list[idx - 1] : null;
                      const next = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
                      return (
                        <>
                          <button
                            type="button"
                            disabled={!prev}
                            onMouseEnter={() => prev && preloadDownloadIntoMemory(prev.id)}
                            onClick={() => prev && handleOpenDownloadedFile(prev)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-full border border-border text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            Anterior
                          </button>
                          <button
                            type="button"
                            disabled={!next}
                            onMouseEnter={() => next && preloadDownloadIntoMemory(next.id)}
                            onClick={() => next && handleOpenDownloadedFile(next)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-full border border-border text-xs font-medium hover:bg-muted disabled:opacity-40 transition-colors"
                          >
                            Próximo
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </>
                      );
                    })()}
                  </div>
                )}
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-3 sm:p-4 bg-muted/20">
                {viewerState.blob ? (
                  <OriginalPdfViewer
                    key={viewerState.entry.id}
                    pdfUrl=""
                    downloadUrl={viewerState.entry.downloadUrl || ""}
                    pdfBlob={viewerState.blob}
                    itemId={viewerState.entry.itemId}
                    cover={viewerState.entry.cover}
                    category={viewerState.entry.category}
                    title={viewerState.entry.title}
                    author={viewerState.entry.author || "Acervo Wotho"}
                    fileSizeFormatted={viewerState.entry.fileSizeFormatted}
                    hasTextMode={false}
                  />
                ) : (
                  <div className="h-full min-h-[320px] flex flex-col items-center justify-center gap-3 text-muted-foreground">
                    <Loader2 className="w-6 h-6 animate-spin text-foreground" />
                    <span className="text-xs font-medium">
                      Abrindo arquivo salvo...
                    </span>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default Profile;
