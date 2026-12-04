import { useState } from "react";
import { Link } from "react-router-dom";
import {
  BookOpen,
  Sparkles,
  ArrowRight,
  Microscope,
  GraduationCap,
  FileText,
  Download,
  Loader2,
  CheckSquare,
  Square,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import ProtectedImage from "@/components/ProtectedImage";
import { Content } from "@/hooks/useContents";
import { hasOriginalPdf } from "@/lib/originalPdfRegistry";
import { downloadRealBook } from "@/lib/mediaDownloaders";
import { notifyDownloadError, notifyDownloadSuccess } from "@/lib/downloadNotifications";

interface BookGridCardProps {
  book: Content;
  free?: boolean;
  selected?: boolean;
  onToggleSelect?: (bookId: string) => void;
  externalDownloading?: boolean;
}

/** Catalog card: 2/3 cover, title, author, category pill, and direct read/download actions */
const BookGridCard = ({
  book,
  free,
  selected = false,
  onToggleSelect,
  externalDownloading = false,
}: BookGridCardProps) => {
  const [localDownloading, setLocalDownloading] = useState(false);
  const isDownloading = localDownloading || externalDownloading;

  const isFree = true;
  const isSci = book.id.startsWith("sci-") || book.tags?.includes("Artigo Científico");
  const isCurr = book.id.startsWith("curr-") || book.tags?.includes("Disciplina Curricular");
  const isBestseller = book.id.startsWith("mod-");
  const hasPdf = hasOriginalPdf(book.id);

  const detailLink = `/livros/${book.id}`;
  const readLink = `/ler/${book.id}`;

  const handleDirectDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isDownloading) return;
    setLocalDownloading(true);
    try {
      const entry = await downloadRealBook({
        book: {
          id: String(book.id),
          title: book.title,
          author: book.author,
          category: book.category,
          description: book.description,
          cover_url: book.cover,
          pdf_url: (book as any).pdf_url,
          download_url: (book as any).download_url,
        },
      });
      notifyDownloadSuccess(entry);
    } catch (err) {
      notifyDownloadError(err, "Não foi possível transferir o livro.");
    } finally {
      setLocalDownloading(false);
    }
  };

  return (
    <Card
      className={`overflow-hidden border bg-card shadow-soft hover:shadow-lg transition-all duration-300 group flex flex-col justify-between ${
        selected ? "border-emerald-500 ring-1 ring-emerald-500/30" : "border-border"
      }`}
    >
      <div className="flex flex-1">
        <div
          className="w-32 sm:w-40 shrink-0 aspect-[2/3] bg-accent overflow-hidden relative"
          data-protected-media
        >
          <Link to={detailLink} className="block w-full h-full">
            <ProtectedImage
              src={book.cover}
              alt={`Capa do livro ${book.title}`}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          </Link>
          {onToggleSelect && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onToggleSelect(String(book.id));
              }}
              title="Selecionar livro para download simultâneo"
              className="absolute bottom-2 left-2 z-20 p-1.5 rounded-lg bg-black/75 hover:bg-black/90 text-white transition-colors cursor-pointer"
            >
              {selected ? (
                <CheckSquare className="h-4 w-4 text-emerald-400" />
              ) : (
                <Square className="h-4 w-4 text-white/80" />
              )}
            </button>
          )}
          {hasPdf && (
            <span className="absolute top-2 right-2 bg-rose-600/95 text-white text-[9px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full shadow-sm backdrop-blur flex items-center gap-1 z-10 pointer-events-none">
              <FileText className="h-2.5 w-2.5" />
              PDF
            </span>
          )}
          {isSci ? (
            <span className="absolute top-2 left-2 bg-teal-600/95 text-white text-[9px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full shadow-sm backdrop-blur flex items-center gap-1 pointer-events-none">
              <Microscope className="h-2.5 w-2.5" />
              Artigo
            </span>
          ) : isCurr ? (
            <span className="absolute top-2 left-2 bg-indigo-600/95 text-white text-[9px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full shadow-sm backdrop-blur flex items-center gap-1 pointer-events-none">
              <GraduationCap className="h-2.5 w-2.5" />
              Didático
            </span>
          ) : isBestseller ? (
            <span className="absolute top-2 left-2 bg-amber-600/95 text-white text-[9px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full shadow-sm backdrop-blur pointer-events-none">
              Guia Analítico
            </span>
          ) : (
            isFree && (
              <span className="absolute top-2 left-2 bg-emerald-600/95 text-white text-[9px] uppercase tracking-wider font-medium px-2 py-0.5 rounded-full shadow-sm backdrop-blur pointer-events-none">
                Completo
              </span>
            )
          )}
        </div>
        <div className="p-4 sm:p-5 flex flex-col justify-between flex-1 min-w-0">
          <div>
            <Link to={detailLink}>
              <h3 className="text-sm sm:text-base font-normal text-card-foreground tracking-tight line-clamp-2 hover:text-primary transition-colors mb-1.5">
                {book.title}
              </h3>
            </Link>
            <div className="flex items-center gap-1.5 text-muted-foreground mb-3 text-xs font-light">
              {isSci ? (
                <Microscope className="h-3 w-3 shrink-0 text-teal-500" />
              ) : isCurr ? (
                <GraduationCap className="h-3 w-3 shrink-0 text-indigo-500" />
              ) : (
                <BookOpen className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate">{book.author}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-accent text-accent-foreground rounded-sm font-light">
                {book.category}
              </span>
              {book.episode_count && book.episode_count > 1 ? (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-primary/10 text-primary font-medium rounded-sm">
                  {book.episode_count} {isSci ? "Seções" : isCurr ? "Unidades" : "Capítulos"}
                </span>
              ) : null}
              {hasPdf && (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-sm font-semibold flex items-center gap-1">
                  <FileText className="h-2.5 w-2.5" />
                  PDF Original
                </span>
              )}
              {isSci ? (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-teal-500/10 text-teal-600 dark:text-teal-400 rounded-sm font-medium flex items-center gap-1">
                  <Microscope className="h-2.5 w-2.5" />
                  Peer-Reviewed
                </span>
              ) : isCurr ? (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-sm font-medium flex items-center gap-1">
                  <GraduationCap className="h-2.5 w-2.5" />
                  Ensino Curricular
                </span>
              ) : isBestseller ? (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-sm font-medium flex items-center gap-1">
                  <Sparkles className="h-2.5 w-2.5" />
                  Guia Analítico
                </span>
              ) : isFree ? (
                <span className="text-[10px] uppercase tracking-wide px-2 py-0.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-sm font-medium flex items-center gap-1">
                  <Sparkles className="h-2.5 w-2.5" />
                  Domínio Público
                </span>
              ) : null}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-border/50 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm sm:text-base font-light text-foreground">
                100% Grátis
              </span>
            </div>
            <div className="flex items-center gap-3">
              {isFree && (
                <button
                  type="button"
                  disabled={isDownloading}
                  onClick={handleDirectDownload}
                  title="Baixar livro completo em PDF (permite baixar vários ao mesmo tempo)"
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {isDownloading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-emerald-500" />
                  )}
                  <span>{isDownloading ? "Baixando..." : "Baixar"}</span>
                </button>
              )}
              <Link
                to={readLink}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
              >
                Ler agora
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
};

export const BookGridCardSkeleton = () => (
  <Card className="overflow-hidden border border-border bg-card shadow-soft flex flex-col justify-between h-56">
    <div className="flex flex-1">
      <div className="w-32 sm:w-40 shrink-0 aspect-[2/3] bg-accent/60 overflow-hidden relative">
        <Skeleton className="w-full h-full rounded-none" />
      </div>
      <div className="p-4 sm:p-5 flex flex-col justify-between flex-1 min-w-0">
        <div>
          <Skeleton className="h-4 w-4/5 mb-2" />
          <Skeleton className="h-3.5 w-1/2 mb-3" />
          <div className="flex gap-1.5 mb-2">
            <Skeleton className="h-4 w-16 rounded-sm" />
            <Skeleton className="h-4 w-12 rounded-sm" />
          </div>
        </div>
        <div className="pt-2 border-t border-border/50 flex items-center justify-between">
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-20 rounded-full" />
        </div>
      </div>
    </div>
  </Card>
);

export default BookGridCard;
