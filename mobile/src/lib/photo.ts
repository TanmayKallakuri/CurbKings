import { ImageManipulator, SaveFormat } from 'expo-image-manipulator'
import { LIMITS } from '@/contracts'

export async function preparePhoto(uri: string): Promise<string> {
  const source = await ImageManipulator.manipulate(uri).renderAsync()
  const longEdge = Math.max(source.width, source.height)
  const context = ImageManipulator.manipulate(source)
  if (longEdge > LIMITS.photoMaxEdgePx) {
    context.resize(
      source.width >= source.height
        ? { width: LIMITS.photoMaxEdgePx }
        : { height: LIMITS.photoMaxEdgePx },
    )
  }
  const result = await (await context.renderAsync()).saveAsync({
    format: SaveFormat.JPEG,
    compress: LIMITS.photoJpegQuality,
  })
  return result.uri
}
