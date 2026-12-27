// A small, fixed list of well-known practice problems. Pendy only links to them; the student solves and marks done.

export interface Problem {
  slug: string
  title: string
  topic: string
  level: 'Easy' | 'Medium'
}

export const PROBLEMS: Problem[] = [
  { slug: 'two-sum', title: 'Two Sum', topic: 'Arrays', level: 'Easy' },
  { slug: 'best-time-to-buy-and-sell-stock', title: 'Best Time to Buy and Sell Stock', topic: 'Arrays', level: 'Easy' },
  { slug: 'product-of-array-except-self', title: 'Product of Array Except Self', topic: 'Arrays', level: 'Medium' },
  { slug: 'maximum-subarray', title: 'Maximum Subarray', topic: 'Arrays', level: 'Medium' },
  { slug: 'merge-intervals', title: 'Merge Intervals', topic: 'Arrays', level: 'Medium' },
  { slug: 'valid-anagram', title: 'Valid Anagram', topic: 'Strings', level: 'Easy' },
  { slug: 'valid-palindrome', title: 'Valid Palindrome', topic: 'Strings', level: 'Easy' },
  { slug: 'longest-substring-without-repeating-characters', title: 'Longest Substring Without Repeating Characters', topic: 'Strings', level: 'Medium' },
  { slug: 'group-anagrams', title: 'Group Anagrams', topic: 'Strings', level: 'Medium' },
  { slug: 'contains-duplicate', title: 'Contains Duplicate', topic: 'Hashing', level: 'Easy' },
  { slug: 'top-k-frequent-elements', title: 'Top K Frequent Elements', topic: 'Hashing', level: 'Medium' },
  { slug: 'longest-consecutive-sequence', title: 'Longest Consecutive Sequence', topic: 'Hashing', level: 'Medium' },
  { slug: 'reverse-linked-list', title: 'Reverse Linked List', topic: 'Linked lists', level: 'Easy' },
  { slug: 'merge-two-sorted-lists', title: 'Merge Two Sorted Lists', topic: 'Linked lists', level: 'Easy' },
  { slug: 'linked-list-cycle', title: 'Linked List Cycle', topic: 'Linked lists', level: 'Easy' },
  { slug: 'remove-nth-node-from-end-of-list', title: 'Remove Nth Node From End of List', topic: 'Linked lists', level: 'Medium' },
  { slug: 'maximum-depth-of-binary-tree', title: 'Maximum Depth of Binary Tree', topic: 'Trees', level: 'Easy' },
  { slug: 'invert-binary-tree', title: 'Invert Binary Tree', topic: 'Trees', level: 'Easy' },
  { slug: 'binary-tree-level-order-traversal', title: 'Binary Tree Level Order Traversal', topic: 'Trees', level: 'Medium' },
  { slug: 'validate-binary-search-tree', title: 'Validate Binary Search Tree', topic: 'Trees', level: 'Medium' },
  { slug: 'number-of-islands', title: 'Number of Islands', topic: 'Graphs', level: 'Medium' },
  { slug: 'rotting-oranges', title: 'Rotting Oranges', topic: 'Graphs', level: 'Medium' },
  { slug: 'clone-graph', title: 'Clone Graph', topic: 'Graphs', level: 'Medium' },
  { slug: 'course-schedule', title: 'Course Schedule', topic: 'Graphs', level: 'Medium' },
  { slug: 'climbing-stairs', title: 'Climbing Stairs', topic: 'Dynamic programming', level: 'Easy' },
  { slug: 'house-robber', title: 'House Robber', topic: 'Dynamic programming', level: 'Medium' },
  { slug: 'coin-change', title: 'Coin Change', topic: 'Dynamic programming', level: 'Medium' },
  { slug: 'longest-increasing-subsequence', title: 'Longest Increasing Subsequence', topic: 'Dynamic programming', level: 'Medium' },
  { slug: 'subsets', title: 'Subsets', topic: 'Recursion and backtracking', level: 'Medium' },
  { slug: 'permutations', title: 'Permutations', topic: 'Recursion and backtracking', level: 'Medium' },
  { slug: 'combination-sum', title: 'Combination Sum', topic: 'Recursion and backtracking', level: 'Medium' },
  { slug: 'combine-two-tables', title: 'Combine Two Tables', topic: 'SQL', level: 'Easy' },
  { slug: 'duplicate-emails', title: 'Duplicate Emails', topic: 'SQL', level: 'Easy' },
  { slug: 'second-highest-salary', title: 'Second Highest Salary', topic: 'SQL', level: 'Medium' },
]

export const problemLink = (p: Problem) => `https://leetcode.com/problems/${p.slug}/`

/** First unsolved problem in a weak topic, easiest first; falls back to any unsolved problem. */
export function pickProblem(weakTopics: string[], solvedLinks: Set<string>): Problem {
  const open = PROBLEMS.filter((p) => !solvedLinks.has(problemLink(p)))
  const pool = open.length ? open : PROBLEMS
  const weak = pool.filter((p) => weakTopics.includes(p.topic))
  const list = weak.length ? weak : pool
  return [...list].sort((a, b) => (a.level === b.level ? 0 : a.level === 'Easy' ? -1 : 1))[0]
}
