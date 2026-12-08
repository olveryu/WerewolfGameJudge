/** Test word category: categories are D1 data, so tests mint a well-formed id of their own. */
import { wordCategoryIdSchema } from '../../../../product/wordSupply/categoryId';

export const TEST_CATEGORY = wordCategoryIdSchema.parse('testCategory');
export const TEST_CATEGORY_NAME = '测试分类';
