import { Link, Navigate } from "react-router-dom";
import { BookOpen } from "lucide-react";
import Navigation from "@/components/Navigation";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useBooks, usePurchases } from "@/hooks/useCatalog";
import { BookGridSkeleton } from "@/components/skeletons/AppSkeletons";

const Library = () => {
  const { user, loading } = useAuth();
  const { data: purchases = [], isLoading } = usePurchases();
  const { data: books = [] } = useBooks();

  if (!loading && !user) return <Navigate to="/auth" replace />;

  const rows = purchases.map((p) => ({ purchase: p, book: books.find((b) => b.id === p.book_id) }));

  return (
    <div className="min-h-screen">
      <Navigation />
      <main className="mx-auto max-w-6xl px-5 py-14">
        <span className="eyebrow">Sua conta</span>
        <h1 className="mt-2 font-display text-3xl md:text-4xl">Minha estante gratuita</h1>

        {isLoading ? (
          <div className="mt-8">
            <BookGridSkeleton count={4} />
          </div>
        ) : rows.length === 0 ? (
          <div className="mt-10 rounded-sm border border-border bg-card p-10 text-center">
            <BookOpen className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-4 text-sm text-muted-foreground">
              Todos os livros do catálogo Wotho estão liberados para leitura gratuita direta no navegador.
            </p>
            <Button asChild className="mt-6">
              <Link to="/livros">Explorar catálogo gratuito</Link>
            </Button>
          </div>
        ) : (
          <section className="mt-10">
            <h2 className="font-display text-xl">Liberados para leitura</h2>
            <div className="mt-5 grid gap-4 md:grid-cols-2">
              {rows.map(({ purchase, book }) => (
                <div key={purchase.id} className="flex items-center justify-between gap-4 rounded-sm border border-border bg-card p-4">
                  <div>
                    <p className="font-display">{book?.title ?? "Livro"}</p>
                    <p className="text-sm text-muted-foreground">{book?.author}</p>
                  </div>
                  <Button asChild size="sm">
                    <Link to={`/ler/${purchase.book_id}`}>Ler</Link>
                  </Button>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default Library;
