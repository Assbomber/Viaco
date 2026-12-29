import { getHomeSnapshot } from "@/features/home/api/getHomeSnapshot";
import { ActivityTicker } from "@/features/home/components/ActivityTicker";
import { FinalCta } from "@/features/home/components/FinalCta";
import { HomeHero } from "@/features/home/components/HomeHero";
import { HowItWorks } from "@/features/home/components/HowItWorks";
import { LiveStatsBand } from "@/features/home/components/LiveStatsBand";
import { LiveStatsProvider } from "@/features/home/components/LiveStatsProvider";
import { MatchTiers } from "@/features/home/components/MatchTiers";
import { TrendingDestinations } from "@/features/home/components/TrendingDestinations";
import { TrendingTripsRail } from "@/features/home/components/TrendingTripsRail";
import { TrustPillars } from "@/features/home/components/TrustPillars";
import { ScrollToTopButton } from "@/components/ui/ScrollToTopButton";

export default async function HomePage() {
  const snapshot = await getHomeSnapshot();

  return (
    <LiveStatsProvider initial={snapshot.stats}>
      <HomeHero destinations={snapshot.destinations} />
      <LiveStatsBand />
      <ActivityTicker events={snapshot.activity} />
      <TrendingTripsRail trips={snapshot.trendingTrips} />
      <TrendingDestinations destinations={snapshot.destinations} />
      <HowItWorks />
      <MatchTiers />
      <TrustPillars />
      <FinalCta />
      <ScrollToTopButton />
    </LiveStatsProvider>
  );
}
