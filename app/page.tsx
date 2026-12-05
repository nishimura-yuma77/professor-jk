import Header from "@/components/feature/Header"
import HeroSection from "@/components/feature/HeroSection"
import WorkSection from "@/components/feature/WorkSection"
import HomeWorkCard from "@/components/feature/works/HomeWorkCard"
import { WORKS } from "@/const/works"
import style from "@/app/page.module.scss"
import ExperimentSection from "@/components/feature/ExperimentSection";
import BlogSection from "@/components/feature/BlogSection";
import DataSection from "@/components/feature/DataSection";
import Footer from "@/components/feature/Footer";
import PageBackground from "@/components/ui/PageBackground"
import ScrollDiagnostics from "@/components/feature/ScrollDiagnostics"
import { ScrollIsolationProvider, ScrollIsolationRegion } from "@/components/feature/ScrollIsolation"

const homeWorks = [...WORKS].sort(
  (a, b) => Number(b.period === "現在") - Number(a.period === "現在")
)

export default function Home() {
  return (
    <ScrollIsolationProvider>
      <Header revealOnScroll />
      <PageBackground className={style.main}>
        <ScrollIsolationRegion name="hero"><HeroSection /></ScrollIsolationRegion>
        <WorkSection>
          {homeWorks.map((work) => <HomeWorkCard key={work.code} work={work} />)}
        </WorkSection>
        <ScrollIsolationRegion name="lower">
          <ExperimentSection />
          <BlogSection />
          <DataSection />
        </ScrollIsolationRegion>
      </PageBackground>
      <ScrollIsolationRegion name="footer"><Footer /></ScrollIsolationRegion>
      <ScrollDiagnostics />
    </ScrollIsolationProvider>
  );
}
