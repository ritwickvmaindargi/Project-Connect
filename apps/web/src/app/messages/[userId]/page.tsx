"use client";
import { useParams } from "next/navigation";
import { Messages } from "@/components/messages";

export default function ChatPage() {
  const { userId } = useParams<{ userId: string }>();
  return <Messages userId={userId} />;
}
