package org.xmcl;

import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.security.ProtectionDomain;
import java.util.*;
import java.util.function.BiFunction;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;
import static org.objectweb.asm.Opcodes.*;

/** Uses the ASM modules already loaded by Forge and NeoForge. */
public final class ForgeZipIndex {
    private static final Map<ZipFile, Map<String, List<ZipEntry>>> indexes = new WeakHashMap<>();
    public static final BiFunction<ZipFile, String, Enumeration<?>> LOOKUP = ForgeZipIndex::entries;

    public static void premain(String args, Instrumentation instrumentation) {
        try {
            instrumentation.addTransformer(new ResourceTransformer());
        } catch (LinkageError | RuntimeException unavailable) {
            System.err.println("[XMCL] Skipping Forge ZIP index: " + unavailable);
        }
    }

    // Bound the number of references per entry even for deeply nested paths.
    private static final int MAX_DEPTH = 4;

    private static int directoryEnd(String path) {
        int end = 0;
        for (int depth = 0; depth < MAX_DEPTH; depth++) {
            int next = path.indexOf('/', end);
            if (next < 0) break;
            end = next + 1;
        }
        return end;
    }

    private static Map<String, List<ZipEntry>> index(ZipFile zip) {
        Map<String, List<ZipEntry>> dirs = new HashMap<>();
        var entries = zip.entries();
        while (entries.hasMoreElements()) {
            var entry = entries.nextElement();
            String name = entry.getName();
            int offset = 0;
            for (int depth = 0; depth < MAX_DEPTH; depth++) {
                offset = name.indexOf('/', offset) + 1;
                if (offset == 0) break;
                String dir = name.substring(0, offset);
                dirs.computeIfAbsent(dir, key -> new ArrayList<>()).add(entry);
            }
        }
        return dirs;
    }

    static Enumeration<?> entries(ZipFile zip, String prefix) {
        // FancyMenu normalizes an empty directory query from "assets/ns//"
        // to "assets/ns/". Select a superset and keep the game's final filter.
        if (prefix.endsWith("//")) prefix = prefix.substring(0, prefix.length() - 1);
        int end = directoryEnd(prefix);
        // JarEntry subclasses can retain the owning JarFile, defeating weak keys.
        if (end == 0 || zip.getClass() != ZipFile.class) return zip.entries();
        Map<String, List<ZipEntry>> dirs;
        synchronized (indexes) {
            dirs = indexes.computeIfAbsent(zip, ForgeZipIndex::index);
        }
        return Collections.enumeration(dirs.getOrDefault(prefix.substring(0, end), List.of()));
    }
}

// Keep ASM references outside the entry point so a missing module cannot abort premain.
final class ResourceTransformer implements ClassFileTransformer {
    @Override
    public byte[] transform(ClassLoader loader, String name, Class<?> type, ProtectionDomain domain, byte[] bytes) {
        if (!"net/minecraft/server/packs/FilePackResources".equals(name)) return null;
        ClassNode node = new ClassNode();
        new ClassReader(bytes).accept(node, 0);
        // Inspect the applied mixin, not the mod filename or its default settings.
        if (node.fields.stream().anyMatch(field ->
                field.desc.equals("Lorg/embeddedt/modernfix/resources/ZipPackIndex;"))) {
            System.out.println("[XMCL] Using ModernFix ZIP index");
            return null;
        }
        for (MethodNode method : node.methods) {
            // SRG names for 1.18, 1.19 and 1.19.3+, then Mojang mappings.
            if (!Set.of("m_7466_", "m_214146_", "m_8031_", "listResources").contains(method.name)) continue;
            var code = method.instructions;
            var ops = Arrays.stream(code.toArray()).filter(i -> i.getOpcode() >= 0).toList();
            for (int i = 1; i + 1 < ops.size(); i++) {
                if (!invokes(ops.get(i), "java/util/zip/ZipFile", "entries")
                    || !(ops.get(i - 1) instanceof VarInsnNode zip) || zip.getOpcode() != ALOAD
                    || !(ops.get(i + 1) instanceof VarInsnNode entries) || entries.getOpcode() != ASTORE) continue;

                // The collection-based versions allocate a result list, and newer
                // versions add an overlay prefix. Locate the loop by data flow.
                int end = i + 2;
                while (end < ops.size() && !invokes(ops.get(end), "java/util/Enumeration", "hasMoreElements")) end++;
                if (end >= ops.size() || end < i + 7 || end > i + 16
                    || !local(ops.get(end - 1), ALOAD, entries.var)
                    || !(ops.get(end - 2) instanceof VarInsnNode prefix) || prefix.getOpcode() != ASTORE
                    || !(ops.get(end - 3) instanceof InvokeDynamicInsnNode concat)
                    || !concat.desc.equals("(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;")
                    || !local(ops.get(end - 4), ALOAD, 3)
                    || !filtersByPrefix(ops, end, prefix.var)) continue;

                // Forge isolates game classes. Cross the loader boundary via java.base only.
                MethodNode hook = new MethodNode();
                hook.visitMethodInsn(INVOKESTATIC, "java/lang/ClassLoader", "getSystemClassLoader", "()Ljava/lang/ClassLoader;", false);
                hook.visitLdcInsn(ForgeZipIndex.class.getName());
                hook.visitMethodInsn(INVOKEVIRTUAL, "java/lang/ClassLoader", "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", false);
                hook.visitLdcInsn("LOOKUP");
                hook.visitMethodInsn(INVOKEVIRTUAL, "java/lang/Class", "getField", "(Ljava/lang/String;)Ljava/lang/reflect/Field;", false);
                hook.visitInsn(ACONST_NULL);
                hook.visitMethodInsn(INVOKEVIRTUAL, "java/lang/reflect/Field", "get", "(Ljava/lang/Object;)Ljava/lang/Object;", false);
                hook.visitTypeInsn(CHECKCAST, "java/util/function/BiFunction");
                hook.visitVarInsn(ALOAD, zip.var);
                hook.visitVarInsn(ALOAD, prefix.var);
                hook.visitMethodInsn(INVOKEINTERFACE, "java/util/function/BiFunction", "apply", "(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;", true);
                hook.visitTypeInsn(CHECKCAST, "java/util/Enumeration");
                hook.visitVarInsn(ASTORE, entries.var);
                code.insert(prefix, hook.instructions);
                ClassWriter writer = new ClassWriter(ClassWriter.COMPUTE_MAXS);
                node.accept(writer);
                System.out.println("[XMCL] Forge ZIP index enabled");
                return writer.toByteArray();
            }
        }
        return null;
    }

    private static boolean invokes(AbstractInsnNode op, String owner, String name) {
        return op instanceof MethodInsnNode call && call.owner.equals(owner) && call.name.equals(name);
    }

    private static boolean filtersByPrefix(List<AbstractInsnNode> ops, int start, int slot) {
        for (int i = start; i < ops.size(); i++) {
            if (local(ops.get(i), ASTORE, slot)) return false;
            // FancyMenu wraps startsWith using MixinExtras. Only accept the known
            // wrapper when its second string argument is the saved prefix.
            if (ops.get(i) instanceof MethodInsnNode call && call.getOpcode() == INVOKESPECIAL
                    && call.owner.equals("net/minecraft/server/packs/FilePackResources")
                    && call.name.endsWith("$wrap_listResourcesPrefix_FancyMenu")
                    && call.desc.startsWith("(Ljava/lang/String;Ljava/lang/String;Lcom/llamalad7/mixinextras/injector/wrapoperation/Operation;")
                    && call.desc.endsWith(")Z") && i >= start + 11
                    && ops.get(i - 6) instanceof VarInsnNode saved && saved.getOpcode() == ALOAD
                    && local(ops.get(i - 10), ASTORE, saved.var)
                    && local(ops.get(i - 11), ALOAD, slot)) return true;
            if (invokes(ops.get(i), "java/lang/String", "startsWith")) return local(ops.get(i - 1), ALOAD, slot);
        }
        return false;
    }

    private static boolean local(AbstractInsnNode node, int opcode, int slot) {
        return node instanceof VarInsnNode var && var.getOpcode() == opcode && var.var == slot;
    }
}
