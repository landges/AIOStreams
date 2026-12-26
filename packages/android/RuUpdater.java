import com.android.tools.smali.dexlib2.DexFileFactory;
import com.android.tools.smali.dexlib2.Opcode;
import com.android.tools.smali.dexlib2.iface.MethodImplementation;
import com.android.tools.smali.dexlib2.iface.instruction.Instruction;
import com.android.tools.smali.dexlib2.iface.instruction.formats.Instruction21c;
import com.android.tools.smali.dexlib2.iface.instruction.formats.Instruction31i;
import com.android.tools.smali.dexlib2.iface.reference.StringReference;
import com.android.tools.smali.dexlib2.immutable.ImmutableDexFile;
import com.android.tools.smali.dexlib2.immutable.instruction.ImmutableInstruction21c;
import com.android.tools.smali.dexlib2.immutable.instruction.ImmutableInstruction31i;
import com.android.tools.smali.dexlib2.immutable.reference.ImmutableStringReference;
import com.android.tools.smali.dexlib2.rewriter.*;
import java.util.HashSet;
import java.util.Set;

/** Adapt just the release check in the hash-pinned 0.22.1 RU template. */
class RuUpdater {
    static String text(Instruction i) {
        if (i.getOpcode() != Opcode.CONST_STRING) return "";
        return ((StringReference) ((Instruction21c) i).getReference()).getString();
    }

    static boolean check(MethodImplementation method) {
        Set<String> strings = new HashSet<>();
        for (var i : method.getInstructions()) strings.add(text(i));
        return strings.contains("/update.json") && strings.contains("versionCode");
    }

    public static void main(String[] args) throws Exception {
        var input = DexFileFactory.loadDexFile(args[0], null);
        int oldCode = Integer.parseInt(args[2]), newCode = Integer.parseInt(args[3]);
        String upstream = "https://github.com/Viren070/AIOStreams/releases/download/";
        String fork = args[4], tag = args[5];
        var module = new RewriterModule() {
            int methods, urls, codes, stable, nightly;

            @Override public Rewriter<MethodImplementation> getMethodImplementationRewriter(Rewriters r) {
                var rewrite = super.getMethodImplementationRewriter(r);
                return body -> {
                    if (!check(body)) return body;
                    methods++;
                    return rewrite.rewrite(body);
                };
            }

            @Override public Rewriter<Instruction> getInstructionRewriter(Rewriters r) {
                return i -> {
                    if (i.getOpcode() == Opcode.CONST_WIDE_32) {
                        var op = (Instruction31i) i;
                        if (op.getNarrowLiteral() == oldCode) {
                            codes++;
                            return new ImmutableInstruction31i(i.getOpcode(), op.getRegisterA(), newCode);
                        }
                    }
                    String value = text(i);
                    String replacement;
                    if (value.equals(upstream)) { urls++; replacement = fork; }
                    else if (value.equals("android")) { stable++; replacement = tag; }
                    else if (value.equals("android-nightly")) { nightly++; replacement = tag; }
                    else return i;
                    return new ImmutableInstruction21c(i.getOpcode(), ((Instruction21c) i).getRegisterA(),
                            new ImmutableStringReference(replacement));
                };
            }
        };
        var rewritten = new DexRewriter(module).getDexFileRewriter().rewrite(input);
        var output = ImmutableDexFile.of(rewritten);
        if (module.methods != 1 || module.urls != 1 || module.codes != 1
                || module.stable != 1 || module.nightly != 1)
            throw new IllegalStateException("Unexpected release check: " + module.methods + "/" +
                    module.urls + "/" + module.codes + "/" + module.stable + "/" + module.nightly);
        DexFileFactory.writeDexFile(args[1], output);
    }
}
