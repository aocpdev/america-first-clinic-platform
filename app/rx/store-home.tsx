import Link from "next/link";
import { ArrowRight, ArrowUpRight, Check, ShoppingBag, Truck, Video } from "lucide-react";
import { StoreHero } from "./store-hero";
import { CategoryRail } from "./category-rail";
import { CatalogFeature } from "./catalog-feature";
import { TelehealthFeature } from "./telehealth-feature";
import { HomeMotion } from "./home-motion";

type HomeProps = {
  base: string;
  categories: React.ComponentProps<typeof CategoryRail>["categories"];
  featured: React.ComponentProps<typeof CatalogFeature>["product"];
  es?: boolean;
  brand?: string;
};

export function StoreHome({
  base,
  categories,
  featured,
  es = false,
  brand = "Go Virtual Health",
}: HomeProps) {
  return (
    <HomeMotion>
      <StoreHero base={base} es={es} />
      <CategoryRail base={base} es={es} categories={categories} />
      <CatalogFeature base={base} es={es} product={featured} />
      <TelehealthFeature base={base} es={es} />
      <section id="how-it-works" className="rx-home-journey" aria-labelledby="rx-journey-title">
        <div className="rx-home-journey-heading" data-rx-reveal>
          <div>
            <p className="rx-home-eyebrow">{es ? "Cómo funciona" : "How it works"}</p>
            <h2 id="rx-journey-title">
              {es ? "Tres pasos sencillos." : "Three simple steps."}
              <br />
              <span>{es ? "Rumbo a tu bienestar." : "One healthier direction."}</span>
            </h2>
          </div>
          <p>
            {es ? "Desde tu pedido hasta tu puerta." : "From your first order to your doorstep."}
            <br />
            {es ? "Tu consulta virtual es gratuita." : "Your telehealth consultation is on us."}
          </p>
        </div>
        <ol className="rx-journey-steps">
          {(es
            ? [
                {
                  title: "Haz tu pedido",
                  text: "Explora los productos, elige lo que se adapte a tus objetivos y haz tu pedido en línea.",
                  label: "Tu próximo paso",
                  Icon: ShoppingBag,
                },
                {
                  title: "Habla con un profesional",
                  text: "En tu consulta gratuita, revisa tus objetivos y si el tratamiento es adecuado para ti.",
                  label: "Consulta gratuita",
                  Icon: Video,
                },
                {
                  title: "Te lo enviamos",
                  text: "Una vez aprobado el tratamiento, preparamos tu pedido. Podrás seguir el envío con tu número de rastreo.",
                  label: "Hasta tu puerta",
                  Icon: Truck,
                },
              ]
            : [
                {
                  title: "Place your order",
                  text: "Explore our products, choose what fits your goals, and place your order online.",
                  label: "Your next step",
                  Icon: ShoppingBag,
                },
                {
                  title: "Connect with a clinician",
                  text: "Complete your free telehealth consultation to review your goals and whether treatment is right for you.",
                  label: "Free consultation",
                  Icon: Video,
                },
                {
                  title: "We ship to you",
                  text: "Once your treatment is approved, we prepare your order for shipping. Follow its journey with your tracking details.",
                  label: "Delivered to your door",
                  Icon: Truck,
                },
              ]
          ).map(({ title, text, label, Icon }, index) => (
            <li key={title} className={`rx-journey-card rx-journey-card-${index + 1}`} data-rx-reveal>
              <div className="rx-journey-card-top">
                <span className="rx-journey-label">
                  {index === 1 && <Check size={13} aria-hidden="true" />}
                  {label}
                </span>
              </div>
              <div className="rx-journey-visual" aria-hidden="true">
                <span className="rx-journey-orbit" />
                <span className="rx-journey-icon">
                  <Icon size={42} strokeWidth={1.25} />
                </span>
                <span className="rx-journey-check">
                  <Check size={16} strokeWidth={2} />
                </span>
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
              {index < 2 && (
                <span className="rx-journey-connector" aria-hidden="true">
                  <ArrowRight size={19} strokeWidth={1.5} />
                </span>
              )}
            </li>
          ))}
        </ol>
        <div className="rx-journey-footer" data-rx-reveal>
          <Link href={`${base}/catalog`} className="rx-home-primary">
            {es ? "Ver tratamientos" : "Explore treatments"} <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <div>
            <p>
              {es
                ? "Consulta virtual incluida sin costo adicional."
                : "Telehealth consultation included at no additional cost."}
            </p>
            <p>
              {es
                ? "Los tratamientos requieren aprobación clínica. Hacer un pedido no garantiza una receta."
                : "Prescription treatments require clinical approval. Ordering does not guarantee a prescription."}
            </p>
          </div>
        </div>
      </section>
      <section className="rx-home-community" aria-labelledby="rx-community-title">
        <div className="rx-home-community-inner" data-rx-reveal>
          <div>
            <p className="rx-home-eyebrow">{es ? "Programa de afiliados" : "The affiliate program"}</p>
            <h2 id="rx-community-title">
              {es ? "Buenas conexiones." : "Good connections."}
              <br />
              <span>{es ? "Nuevas posibilidades." : "New possibilities."}</span>
            </h2>
            <p>
              {es
                ? "Conecta a tu comunidad con"
                : "Creators, trainers, gyms and community builders: discover a new way to connect your audience with"}{" "}
              {brand}.
            </p>
          </div>
          <Link href={`${base}/affiliates`} className="rx-community-link">
            <span className="rx-community-arrow" aria-hidden="true">
              <ArrowUpRight size={34} strokeWidth={1.3} />
            </span>
            <span>{es ? "Ver programa" : "Explore the program"}</span>
          </Link>
        </div>
      </section>
    </HomeMotion>
  );
}
