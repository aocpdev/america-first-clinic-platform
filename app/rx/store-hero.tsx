import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";

export function StoreHero({ base, es = false }: { es?: boolean; base: string }) {
  return <section className="rx-home-hero" aria-labelledby="rx-home-heading">
    <div className="rx-home-hero-shell">
      <div className="rx-home-copy rx-enter">
        <p className="rx-home-eyebrow">{es ? "Bienestar a tu manera" : "Wellness, on your terms"}</p>
        <h1 id="rx-home-heading">{es ? "Tu próxima etapa." : "Your next chapter."}<br /><span>{es ? "Empieza contigo." : "Starts with you."}</span></h1>
        <p className="rx-home-intro">{es ? "Explora productos y programas para tus objetivos, tu rutina y lo que viene." : "A little more you. Explore products and programs for your goals, your routine, and whatever comes next."}</p>
        <div className="rx-home-actions"><a href="#categories" className="rx-home-primary">{es ? "Elige tu objetivo" : "Find your focus"} <ArrowRight size={18} aria-hidden="true" /></a><Link href={`${base}/catalog#catalog`} className="rx-home-secondary">{es ? "Ver productos" : "Shop the collection"} <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
        <p className="rx-home-preview">{es ? "Envío e impuestos incluidos." : "Shipping and taxes included."}</p>
      </div>
      <div className="rx-home-photo">
        <Image src="/rx/wellness/hero-v1.webp" alt="A woman enjoying a quiet, sunlit moment at home" fill priority sizes="(max-width: 760px) 100vw, 50vw" />
        <div className="rx-home-photo-caption"><span>{es ? "Otra perspectiva." : "A fresh perspective."}</span><p>{es ? "Más posibilidades." : "More possibilities."}<br />{es ? "A tu ritmo." : "At your pace."}</p></div>
      </div>
    </div>
    <div className="rx-home-reassurance"><span>{es ? "Explora por objetivo" : "Explore by your goals"}</span><span>{es ? "Detalles claros" : "Clear product details"}</span><span>{es ? "Precios actuales" : "Current catalog pricing"}</span></div>
  </section>;
}
