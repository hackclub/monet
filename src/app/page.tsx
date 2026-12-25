import { redirect } from "next/navigation";

// Until a version is chosen, the home page opens version A.
export default function Home() {
  redirect("/overview/statement");
}
