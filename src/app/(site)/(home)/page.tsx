import { getSelectedProjects, getSettings, getTestimonials } from "@/lib/data";
import { whatsappHref } from "@/lib/media";
import { HomeView } from "@/components/site/home-view";

export default async function HomePage() {
  const [s, projects, testimonials] = await Promise.all([
    getSettings(),
    getSelectedProjects(6),
    getTestimonials(),
  ]);
  const social = [
    { label: "LinkedIn", href: s.linkedin },
    { label: "WhatsApp", href: s.whatsapp && whatsappHref(s.whatsapp) },
    { label: "Email", href: s.email && `mailto:${s.email}` },
  ].filter((l) => l.href);
  return <HomeView name={s.heroName} social={social} projects={projects} testimonials={testimonials} />;
}
