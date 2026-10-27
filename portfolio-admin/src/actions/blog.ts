"use server"

import { db } from "@/lib/db"
import { put } from "@vercel/blob"
import { redirect } from "next/navigation"
import { requireAdmin } from "@/lib/session"

export async function createPost(formData: FormData) {
  await requireAdmin()

  const title = formData.get("title") as string
  const content = formData.get("content") as string
  const excerpt = formData.get("excerpt") as string
  const imageFile = formData.get("image") as File

  let imageUrl: string | null = null

  if (imageFile && imageFile.size > 0) {
    // const { url } = await put('articles/blob.txt', 'Hello World!', { access: 'private' });
    const putResult = await put(imageFile.name, imageFile, { access: "public" })
    imageUrl = putResult.url
  }

  await db.blogPost.create({ data: { title, content, excerpt, imageUrl } })
  // Add success message here
}

export async function getPosts() {
  return db.blogPost.findMany({ orderBy: { createdAt: "desc" } })
}

export async function getPostById(id: string) {
  return db.blogPost.findUnique({
    where: { id },
  });
}

export async function deletePost(formData: FormData) {
  await requireAdmin();

  const id = formData.get("id") as string;

  await db.blogPost.delete({
    where: { id },
  });

  redirect("/blog?deleted=1");
}