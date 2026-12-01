import { Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/AuthContext";
import { RedirectAuthenticatedMember, RequireAdmin, RequireAuth } from "./components/AuthRoutes";
import { SiteLayout } from "./components/SiteLayout";
import { ArticlePage } from "./pages/ArticlePage";
import { ArticlesPage } from "./pages/ArticlesPage";
import { AuthorPage } from "./pages/AuthorPage";
import { CategoryArticlesPage } from "./pages/CategoryArticlesPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { HomePage } from "./pages/HomePage";
import { InformationPage } from "./pages/InformationPage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SignupPage } from "./pages/SignupPage";
import { WritePage } from "./pages/WritePage";
import { AdminPage } from "./pages/AdminPage";

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<HomePage />} />
          <Route path="articles" element={<ArticlesPage />} />
          <Route path="articles/:slug" element={<ArticlePage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="categories/:slug" element={<CategoryArticlesPage />} />
          <Route path="authors/:username" element={<AuthorPage />} />
          <Route path="about" element={<InformationPage />} />
          <Route path="contact" element={<InformationPage />} />
          <Route path="privacy" element={<InformationPage />} />
          <Route path="terms" element={<InformationPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route element={<RedirectAuthenticatedMember />}>
            <Route path="login" element={<LoginPage />} />
            <Route path="signup" element={<SignupPage />} />
          </Route>
          <Route element={<RequireAuth />}>
            <Route path="profile" element={<ProfilePage />} />
            <Route path="write" element={<WritePage />} />
          </Route>
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}