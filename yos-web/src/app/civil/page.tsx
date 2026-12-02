import { redirect } from 'next/navigation';

// Civil Operations and the Daily Site Diary are one screen, so this legacy route
// forwards to the dashboard panel rather than rendering a second copy of it.
export default function Page() {
  redirect('/?tab=daily_report');
}
