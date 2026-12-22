
import { allBlogs as everyBlog } from "contentlayer/generated";
import BlogLayoutThree from "@/src/components/Blog/BlogLayoutThree";
import Categories from "@/src/components/Blog/Categories";
import GithubSlugger, { slug } from "github-slugger";
import { liveBlogs } from "@/src/utils";

const slugger = new GithubSlugger();

// Hide unpublished and scheduled (future-dated) posts
const allBlogs = liveBlogs(everyBlog);

export async function generateStaticParams() {
  const categories = [];
  const paths = [{ slug: "all" }];

  allBlogs.forEach((blog) => {
    if (blog?.isPublished && Array.isArray(blog?.tags)) {
      blog.tags.forEach((tag) => {
        const slugified = slugger.slug(tag);

        if (!categories.includes(slugified)) {
          categories.push(slugified);
          paths.push({ slug: slugified });
        }
      });
    }
  });

  return paths;
}

export async function generateMetadata({ params }) {
  const { slug: categorySlug } = await params;

  return {
    title: `${categorySlug.replaceAll("-", " ")} Blogs`,
    description: `Learn more about ${
      categorySlug === "all" ? "web development" : categorySlug
    } through our collection of expert blogs and tutorials`,
  };
}

const CategoryPage = async ({ params }) => {
  const { slug: categorySlug } = await params;

  const allCategories = ["all"];

  allBlogs.forEach((blog) => {
    if (Array.isArray(blog?.tags)) {
      blog.tags.forEach((tag) => {
        const slugified = slug(tag);

        if (!allCategories.includes(slugified)) {
          allCategories.push(slugified);
        }
      });
    }
  });

  allCategories.sort();

  const blogs = allBlogs.filter((blog) => {
    if (!blog?.isPublished) {
      return false;
    }

    if (categorySlug === "all") {
      return true;
    }

    if (!Array.isArray(blog?.tags)) {
      return false;
    }

    return blog.tags.some((tag) => slug(tag) === categorySlug);
  });

  return (
    <article className="mt-12 flex flex-col text-dark dark:text-light">
      <div className="px-5 sm:px-10 md:px-24 sxl:px-32 flex flex-col">
        <h1 className="mt-6 font-semibold text-2xl md:text-4xl lg:text-5xl">
          #{categorySlug}
        </h1>

        <span className="mt-2 inline-block">
          Discover more categories and expand your knowledge!
        </span>
      </div>

      <Categories
        categories={allCategories}
        currentSlug={categorySlug}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 grid-rows-2 gap-16 mt-5 sm:mt-10 md:mt-24 sxl:mt-32 px-5 sm:px-10 md:px-24 sxl:px-32">
        {blogs.map((blog, index) => (
          <article key={blog._id || index} className="col-span-1 row-span-1 relative">
            <BlogLayoutThree blog={blog} />
          </article>
        ))}
      </div>
    </article>
  );
};

export default CategoryPage;
