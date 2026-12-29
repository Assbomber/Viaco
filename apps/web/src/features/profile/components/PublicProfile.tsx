"use client";

import { useParams } from "next/navigation";
import { ProfilePage } from "./ProfilePage";

export function PublicProfile() {
  const { id } = useParams<{ id: string }>();
  return <ProfilePage userId={id} />;
}
