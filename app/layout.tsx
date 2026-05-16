export const metadata = {
  title: "CIscope — stop wasting GitHub Actions money",
  description: "See exactly where your CI minutes and dollars go.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
