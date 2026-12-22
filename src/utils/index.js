import { compareDesc, parseISO } from "date-fns";

export const cx = (...classNames) => classNames.filter(Boolean).join(" ");

export const sortBlogs = (blogs) => {
  return blogs
    .slice()
    .sort((a, b) =>
      compareDesc(parseISO(a.publishedAt), parseISO(b.publishedAt))
    );
};

/**
 * A post is live when it is published and its publish date is not in the future.
 * Future-dated posts (scheduled from Blog Studio) appear on the first build after
 * their date - see README "Scheduled publishing".
 */
export const isLive = (blog, now = Date.now()) =>
  blog?.isPublished !== false &&
  (!blog?.publishedAt || new Date(blog.publishedAt).getTime() <= now);

export const liveBlogs = (blogs) => blogs.filter((blog) => isLive(blog));
