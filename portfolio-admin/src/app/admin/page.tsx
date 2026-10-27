import { createPost } from "@/actions/blog"
import { requireAdminPage } from "@/lib/session"

export default async function AdminPage() {
  const session = await requireAdminPage()
  return (
    <div className="p-10">
      <h1 className="text-2xl mb-6">Admin Dashboard</h1>

      <p>Welcome {session.user?.email}</p>
      <h1 className="text-2xl mb-6">Create Blog Post</h1>

      <form action={createPost} className="flex flex-col gap-4">
        <input name="title" placeholder="Title" className="border p-2"/>
        <textarea name="content" placeholder="Content" className="border p-2"/>
        <input name="excerpt" placeholder="Excerpt" className="border p-2"/>
        <input type="file" name="image"/>
        <button className="bg-black text-white p-2">Publish</button>
      </form>
    </div>
  )
}