import { createFileRoute } from "@tanstack/react-router";
import { ErrorPage } from "../components/ErrorPage";

export const Route = createFileRoute("/auth-error")({
  component: AuthErrorPage,
});

function AuthErrorPage() {
  return <ErrorPage type="generic" title="เข้าสู่ระบบไม่สำเร็จ" description="กรุณาลองใหม่อีกครั้ง" />;
}
