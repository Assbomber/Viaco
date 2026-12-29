import type { Metadata } from "next";
import { ProfilePage } from "@/features/profile/components/ProfilePage";

export const metadata: Metadata = {
  title: "My profile",
  description: "Your trail, city passport, badges and travel details on Viaco.",
};

export default function MyProfilePage() {
  return <ProfilePage userId={null} />;
}
